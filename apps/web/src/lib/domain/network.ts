import type { Channel } from '@ldk-server-manager/client';
import { formatScid } from '$lib/utils/scid';

/** Public channels are in the gossip graph. Private ones are known only to this node. */
export type Visibility = 'public' | 'private';

export interface EgoEdge {
	peerId: string;
	visibility: Visibility;
	capacitySats: bigint;
	scid: string;
}

export function visibilityOf(channel: Pick<Channel, 'isAnnounced'>): Visibility {
	return channel.isAnnounced ? 'public' : 'private';
}

/** Our channels, one edge each. This is the neighborhood worth drawing, not the 20k-channel gossip graph. */
export function egoEdges(channels: Channel[]): EgoEdge[] {
	return channels.map((channel) => ({
		peerId: channel.counterpartyNodeId,
		visibility: visibilityOf(channel),
		capacitySats: channel.channelValueSats,
		scid: formatScid(channel.shortChannelId)
	}));
}

export function visibilityCounts(edges: EgoEdge[]): { public: number; private: number } {
	return {
		public: edges.filter((edge) => edge.visibility === 'public').length,
		private: edges.filter((edge) => edge.visibility === 'private').length
	};
}

export interface PlacedPeer {
	id: string;
	x: number;
	y: number;
	/** Public if every channel to this peer is announced. Mixed peers stay private so the internal edge is not hidden. */
	visibility: Visibility;
}

/** Peers on a ring around us. One node per counterparty, even if we have two channels to them. */
export function placePeers(edges: EgoEdge[], cx: number, cy: number, radius: number): PlacedPeer[] {
	const byPeer = new Map<string, Visibility>();
	for (const edge of edges) {
		const prev = byPeer.get(edge.peerId);
		byPeer.set(
			edge.peerId,
			prev === 'private' || edge.visibility === 'private' ? 'private' : 'public'
		);
	}
	const ids = [...byPeer.keys()];
	return ids.map((id, i) => {
		const angle = -Math.PI / 2 + (2 * Math.PI * i) / ids.length;
		return {
			id,
			x: cx + radius * Math.cos(angle),
			y: cy + radius * Math.sin(angle),
			visibility: byPeer.get(id) ?? 'public'
		};
	});
}

/** How many of a node's public channels to draw in one hop. The rest stay unloaded. */
export const EXPANSION_PAGE = 6;

/** Self is hop 0, a friend is hop 1, their friend is hop 2. The drawing stops at this hop. */
export const MAX_HOP = 3;

export interface ChannelEnds {
	nodeOne: string;
	nodeTwo: string;
}

/** The other end of an announced channel. */
export function otherEnd(channel: ChannelEnds, nodeId: string): string {
	const id = nodeId.toLowerCase();
	return channel.nodeOne.toLowerCase() === id ? channel.nodeTwo : channel.nodeOne;
}

export function scidKey(scid: bigint): string {
	return scid.toString();
}

export function hiddenCount(total: number, shown: number): number {
	return Math.max(0, total - shown);
}

/** A node's announced channels, loaded only after the user asks. */
export interface Expansion {
	status: 'loading' | 'ready' | 'missing' | 'error';
	scids?: bigint[];
	/** Far node id, keyed by scid decimal. Absent means that end is not loaded. */
	resolved: Record<string, string>;
	shown: number;
}

/** A public channel the user opened from the gossip graph, not from a friend. */
export interface PulledChannel {
	scid: bigint;
	ends: [string, string];
}

export type SceneKind = 'self' | 'peer' | 'far' | 'ghost' | 'more' | 'unloaded' | 'empty';

export interface SceneNode {
	key: string;
	kind: SceneKind;
	x: number;
	y: number;
	label: string;
	title: string;
	nodeId?: string;
	ownerId?: string;
	scid?: bigint;
	/** Distance from us. Absent on marks that are not nodes. */
	hop?: number;
	visibility?: Visibility;
}

export interface SceneEdge {
	key: string;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	kind: 'public' | 'private' | 'unloaded';
}

export interface Scene {
	nodes: SceneNode[];
	edges: SceneEdge[];
	width: number;
	height: number;
}

export type GraphAction =
	| { type: 'lookup'; nodeId: string }
	| { type: 'load-edges'; nodeId: string }
	| { type: 'resolve'; ownerId: string; scid: bigint }
	| { type: 'more'; ownerId: string };

export interface LayoutInput {
	selfId: string;
	selfLabel: string;
	edges: EgoEdge[];
	/** Keyed by lowercased node id. A missing key means that node's public edges are not loaded. */
	expansions: Record<string, Expansion>;
	pulled?: PulledChannel[];
	label: (id: string) => string;
}

interface Point {
	x: number;
	y: number;
}

function fromCenter(at: Point, dist: number): Point {
	const len = Math.hypot(at.x, at.y);
	if (len < 1) return { x: 0, y: -dist };
	return { x: at.x + (at.x / len) * dist, y: at.y + (at.y / len) * dist };
}

function fanPoint(at: Point, index: number, count: number, dist: number): Point {
	const base = Math.hypot(at.x, at.y) < 1 ? -Math.PI / 2 : Math.atan2(at.y, at.x);
	const spread = Math.min(1.4, Math.max(0.45, 0.28 * Math.max(0, count - 1)));
	const t = count <= 1 ? 0 : index / (count - 1) - 0.5;
	const angle = base + t * spread;
	return { x: at.x + dist * Math.cos(angle), y: at.y + dist * Math.sin(angle) };
}

/**
 * Ego ring, plus whatever the user has opened.
 * A friend with no expansion is a "+" : the edges exist as a thing to load, and are not loaded.
 * Opening one draws a page of friend-of-a-friend nodes. The rest of that node's channels stay a "+N".
 */
export function layoutScene(input: LayoutInput): Scene {
	const selfId = input.selfId.toLowerCase();
	const peers = placePeers(input.edges, 0, 0, input.edges.length <= 1 ? 120 : 156);
	const nodes: SceneNode[] = [];
	const edges: SceneEdge[] = [];
	const placed = new Map<string, Point>();
	const visibility = new Map<string, Visibility>();

	const hopOf = new Map<string, number>();
	nodes.push({
		key: 'self',
		kind: 'self',
		x: 0,
		y: 0,
		label: input.selfLabel,
		title: input.selfLabel,
		nodeId: selfId,
		hop: 0
	});
	placed.set(selfId, { x: 0, y: 0 });
	hopOf.set(selfId, 0);

	for (const peer of peers) {
		const id = peer.id.toLowerCase();
		if (placed.has(id)) continue;
		nodes.push({
			key: `peer:${id}`,
			kind: 'peer',
			x: peer.x,
			y: peer.y,
			label: input.label(peer.id),
			title: peer.id,
			nodeId: id,
			visibility: peer.visibility,
			hop: 1
		});
		placed.set(id, { x: peer.x, y: peer.y });
		hopOf.set(id, 1);
		visibility.set(id, peer.visibility);
	}

	for (const edge of input.edges) {
		const id = edge.peerId.toLowerCase();
		const at = placed.get(id);
		if (!at) continue;
		edges.push({
			key: `ego:${id}:${edge.scid}`,
			x1: 0,
			y1: 0,
			x2: at.x,
			y2: at.y,
			kind: edge.visibility
		});
	}

	let island = 0;
	for (const pulled of input.pulled ?? []) {
		const [a, b] = [pulled.ends[0].toLowerCase(), pulled.ends[1].toLowerCase()];
		island = placeEnd(a, b, island, selfId, placed, nodes, hopOf, input.label);
		island = placeEnd(b, a, island, selfId, placed, nodes, hopOf, input.label);
		const pa = placed.get(a);
		const pb = placed.get(b);
		if (!pa || !pb) continue;
		edges.push({
			key: `pulled:${scidKey(pulled.scid)}`,
			x1: pa.x,
			y1: pa.y,
			x2: pb.x,
			y2: pb.y,
			kind: 'public'
		});
	}

	const pending = [...placed.keys()].filter((id) => id !== selfId);
	const seen = new Set<string>();
	while (pending.length) {
		const ownerId = pending.shift()!;
		if (seen.has(ownerId)) continue;
		seen.add(ownerId);
		const at = placed.get(ownerId);
		const hop = hopOf.get(ownerId) ?? 1;
		if (!at || hop >= MAX_HOP) continue;
		attach(ownerId, at, hop, input, nodes, edges, placed, hopOf, pending);
	}

	return fit(nodes, edges);
}

function placeEnd(
	id: string,
	otherId: string,
	island: number,
	selfId: string,
	placed: Map<string, Point>,
	nodes: SceneNode[],
	hopOf: Map<string, number>,
	label: (id: string) => string
): number {
	if (placed.has(id) || id === selfId) return island;
	const other = placed.get(otherId);
	const at = other
		? fromCenter(other, 96)
		: { x: island % 2 === 0 ? -80 : 80, y: 250 + Math.floor(island / 2) * 56 };
	const hop = Math.min(MAX_HOP, (hopOf.get(otherId) ?? 1) + 1);
	nodes.push({
		key: `far:${id}`,
		kind: 'far',
		x: at.x,
		y: at.y,
		label: label(id),
		title: id,
		nodeId: id,
		hop
	});
	placed.set(id, at);
	hopOf.set(id, hop);
	return other ? island : island + 1;
}

function attach(
	ownerId: string,
	at: Point,
	hop: number,
	input: LayoutInput,
	nodes: SceneNode[],
	edges: SceneEdge[],
	placed: Map<string, Point>,
	hopOf: Map<string, number>,
	pending: string[]
) {
	const expansion = input.expansions[ownerId];
	if (!expansion || expansion.status === 'loading' || expansion.status === 'error') {
		const badge = { x: at.x + 18, y: at.y - 18 };
		const next = hop + 1;
		nodes.push({
			key: `unloaded:${ownerId}`,
			kind: 'unloaded',
			x: badge.x,
			y: badge.y,
			label: expansion?.status === 'loading' ? '…' : expansion?.status === 'error' ? '!' : '+',
			title:
				expansion?.status === 'loading'
					? 'Loading public edges'
					: expansion?.status === 'error'
						? 'Could not load public edges. Click to try again.'
						: next >= MAX_HOP
							? `Open hop ${next}. The drawing stops there.`
							: `Open hop ${next}. Public edges are not loaded.`,
			ownerId
		});
		return;
	}
	const scids = expansion.scids ?? [];
	if (expansion.status === 'missing' || scids.length === 0) {
		nodes.push({
			key: `empty:${ownerId}`,
			kind: 'empty',
			x: at.x + 18,
			y: at.y - 18,
			label: '0',
			title: 'No public edges in the gossip graph',
			ownerId
		});
		return;
	}

	const visible = scids.slice(0, expansion.shown);
	const fanR = visible.length > 4 ? 150 : 96;
	visible.forEach((scid, index) => {
		const key = scidKey(scid);
		const farId = expansion.resolved[key]?.toLowerCase();
		if (farId && placed.has(farId)) {
			const far = placed.get(farId)!;
			edges.push({
				key: `pub:${ownerId}:${key}`,
				x1: at.x,
				y1: at.y,
				x2: far.x,
				y2: far.y,
				kind: 'public'
			});
			return;
		}
		const spot = fanPoint(at, index, visible.length, fanR);
		if (farId) {
			const nextHop = hop + 1;
			nodes.push({
				key: `far:${farId}`,
				kind: 'far',
				x: spot.x,
				y: spot.y,
				label: input.label(farId),
				title: nextHop >= MAX_HOP ? `Hop ${nextHop}. The drawing stops here.` : farId,
				nodeId: farId,
				hop: nextHop
			});
			placed.set(farId, spot);
			hopOf.set(farId, nextHop);
			if (nextHop < MAX_HOP) pending.push(farId);
			edges.push({
				key: `pub:${ownerId}:${key}`,
				x1: at.x,
				y1: at.y,
				x2: spot.x,
				y2: spot.y,
				kind: 'public'
			});
			return;
		}
		nodes.push({
			key: `ghost:${ownerId}:${key}`,
			kind: 'ghost',
			x: spot.x,
			y: spot.y,
			label: '',
			title: `Channel ${formatScid(scid)} is not loaded`,
			ownerId,
			scid
		});
		edges.push({
			key: `ghost:${ownerId}:${key}`,
			x1: at.x,
			y1: at.y,
			x2: spot.x,
			y2: spot.y,
			kind: 'unloaded'
		});
	});

	const hidden = hiddenCount(scids.length, expansion.shown);
	if (hidden > 0) {
		const more = fromCenter(at, fanR + 72);
		nodes.push({
			key: `more:${ownerId}`,
			kind: 'more',
			x: more.x,
			y: more.y,
			label: `+${hidden}`,
			title: `${hidden} more public channels, not loaded`,
			ownerId
		});
	}
}

function fit(nodes: SceneNode[], edges: SceneEdge[]): Scene {
	const pad = 48;
	let minX = 0;
	let minY = 0;
	let maxX = 0;
	let maxY = 0;
	for (const node of nodes) {
		minX = Math.min(minX, node.x);
		minY = Math.min(minY, node.y);
		maxX = Math.max(maxX, node.x);
		maxY = Math.max(maxY, node.y);
	}
	const width = Math.max(640, maxX - minX + pad * 2);
	const height = Math.max(336, maxY - minY + pad * 2);
	const ox = pad - minX + (width - (maxX - minX + pad * 2)) / 2;
	const oy = pad - minY + (height - (maxY - minY + pad * 2)) / 2;
	return {
		width,
		height,
		nodes: nodes.map((node) => ({ ...node, x: node.x + ox, y: node.y + oy })),
		edges: edges.map((edge) => ({
			...edge,
			x1: edge.x1 + ox,
			y1: edge.y1 + oy,
			x2: edge.x2 + ox,
			y2: edge.y2 + oy
		}))
	};
}
