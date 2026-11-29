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
