import { describe, expect, it } from 'vitest';
import type { Channel } from '@ldk-server-manager/client';
import {
	egoEdges,
	hiddenCount,
	layoutScene,
	otherEnd,
	placePeers,
	visibilityCounts,
	visibilityOf,
	type Expansion,
	type PulledChannel
} from './network';

function channel(
	over: Partial<Channel> & Pick<Channel, 'counterpartyNodeId' | 'isAnnounced'>
): Channel {
	return {
		channelId: 'c',
		userChannelId: 'u',
		channelValueSats: 1000n,
		feerateSatPer1000Weight: 0,
		outboundCapacityMsat: 0n,
		inboundCapacityMsat: 0n,
		isOutbound: true,
		isChannelReady: true,
		isUsable: true,
		nextOutboundHtlcLimitMsat: 0n,
		nextOutboundHtlcMinimumMsat: 0n,
		counterpartyUnspendablePunishmentReserve: 0n,
		inboundHtlcMinimumMsat: 0n,
		...over
	} as Channel;
}

describe('ego network', () => {
	it('marks announced channels public and the rest private', () => {
		expect(visibilityOf({ isAnnounced: true })).toBe('public');
		expect(visibilityOf({ isAnnounced: false })).toBe('private');
	});

	it('counts our channels, not the gossip graph', () => {
		const edges = egoEdges([
			channel({ counterpartyNodeId: '02aa', isAnnounced: true, shortChannelId: 1n }),
			channel({ counterpartyNodeId: '03bb', isAnnounced: false })
		]);
		expect(visibilityCounts(edges)).toEqual({ public: 1, private: 1 });
		expect(edges[1].scid).toBe('pending');
	});

	it('keeps a mixed peer private so the internal channel is not drawn as public', () => {
		const edges = egoEdges([
			channel({ counterpartyNodeId: '02aa', isAnnounced: true }),
			channel({ counterpartyNodeId: '02aa', isAnnounced: false })
		]);
		const [peer] = placePeers(edges, 0, 0, 10);
		expect(peer.visibility).toBe('private');
		expect(placePeers(edges, 0, 0, 10)).toHaveLength(1);
	});
});

const label = (id: string) => id.slice(0, 4);

function sceneFor(expansions: Record<string, Expansion> = {}, pulled: PulledChannel[] = []) {
	return layoutScene({
		selfId: '02self',
		selfLabel: 'us',
		edges: egoEdges([
			channel({ counterpartyNodeId: '02aa', isAnnounced: false }),
			channel({ counterpartyNodeId: '03bb', isAnnounced: true })
		]),
		expansions,
		pulled,
		label
	});
}

describe('lazy neighborhood', () => {
	it('names the other end of an announced channel', () => {
		expect(otherEnd({ nodeOne: '02AA', nodeTwo: '03bb' }, '02aa')).toBe('03bb');
		expect(hiddenCount(10, 8)).toBe(2);
	});

	it('draws a friend as not loaded until its public edges are requested', () => {
		const scene = sceneFor();
		expect(scene.nodes.filter((node) => node.kind === 'unloaded')).toHaveLength(2);
		expect(scene.nodes.some((node) => node.kind === 'ghost' || node.kind === 'far')).toBe(false);
	});

	it('draws an unresolved announced channel as a ghost, not as a friend of a friend', () => {
		const scene = sceneFor({
			'02aa': { status: 'ready', scids: [1n, 2n], resolved: {}, shown: 2 }
		});
		expect(scene.nodes.filter((node) => node.kind === 'ghost')).toHaveLength(2);
		expect(scene.edges.filter((edge) => edge.kind === 'unloaded')).toHaveLength(2);
		expect(scene.nodes.some((node) => node.kind === 'far')).toBe(false);
	});

	it('places a resolved end once, and leaves that node unloaded for the next hop', () => {
		const scene = sceneFor({
			'02aa': { status: 'ready', scids: [9n], resolved: { '9': '03cc' }, shown: 1 }
		});
		const fars = scene.nodes.filter((node) => node.nodeId === '03cc');
		expect(fars).toHaveLength(1);
		expect(scene.nodes.some((node) => node.kind === 'unloaded' && node.ownerId === '03cc')).toBe(
			true
		);
		expect(scene.edges.some((edge) => edge.kind === 'public' && edge.key.includes('9'))).toBe(true);
	});

	it('does not draw us a second time when the far end is this node', () => {
		const scene = sceneFor({
			'03bb': { status: 'ready', scids: [4n], resolved: { '4': '02self' }, shown: 1 }
		});
		expect(scene.nodes.filter((node) => node.kind === 'self')).toHaveLength(1);
		expect(scene.nodes.some((node) => node.nodeId === '02self' && node.kind !== 'self')).toBe(
			false
		);
	});

	it('keeps the channels past the page as one unloaded chip', () => {
		const scids = Array.from({ length: 10 }, (_, i) => BigInt(i + 1));
		const scene = sceneFor({
			'02aa': { status: 'ready', scids, resolved: {}, shown: 8 }
		});
		expect(scene.nodes.find((node) => node.kind === 'more')?.label).toBe('+2');
		expect(scene.nodes.filter((node) => node.kind === 'ghost')).toHaveLength(8);
	});

	it('stops at hop 3, so the next node is not drawn and has no plus', () => {
		const scene = sceneFor({
			'02aa': { status: 'ready', scids: [9n], resolved: { '9': '03cc' }, shown: 1 },
			'03cc': { status: 'ready', scids: [11n], resolved: { '11': '04dd' }, shown: 1 },
			'04dd': { status: 'ready', scids: [12n], resolved: { '12': '05ee' }, shown: 1 }
		});
		expect(scene.nodes.find((node) => node.nodeId === '03cc')?.hop).toBe(2);
		expect(scene.nodes.find((node) => node.nodeId === '04dd')?.hop).toBe(3);
		expect(scene.nodes.some((node) => node.nodeId === '05ee')).toBe(false);
		expect(scene.nodes.some((node) => node.ownerId === '04dd')).toBe(false);
	});

	it('pulls an opened gossip channel in without inventing a second copy of a friend', () => {
		const scene = sceneFor({}, [{ scid: 7n, ends: ['02aa', '03dd'] }]);
		expect(scene.nodes.filter((node) => node.nodeId === '02aa')).toHaveLength(1);
		expect(scene.nodes.some((node) => node.nodeId === '03dd')).toBe(true);
		expect(scene.edges.some((edge) => edge.key === 'pulled:7')).toBe(true);
	});
});
