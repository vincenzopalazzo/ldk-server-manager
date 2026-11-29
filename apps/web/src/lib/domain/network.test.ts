import { describe, expect, it } from 'vitest';
import type { Channel } from '@ldk-server-manager/client';
import { egoEdges, placePeers, visibilityCounts, visibilityOf } from './network';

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
