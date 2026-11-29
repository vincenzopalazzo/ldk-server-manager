<script lang="ts">
	import { Button, Caption, Card, Input, KV, StatCard } from '@ldk-server-manager/ui';
	import NetworkGraph from '$lib/components/NetworkGraph.svelte';
	import { requireClient } from '$lib/api/client.svelte';
	import { egoEdges, visibilityCounts, type EgoEdge } from '$lib/domain/network';
	import { aliases } from '$lib/state/aliases.svelte';
	import { graphChannelCount, graphNodeCount } from '$lib/state/graph.svelte';
	import { channels, nodeInfo } from '$lib/state/node.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import { describeError } from '$lib/state/resource.svelte';
	import { relativeTime, truncateId } from '$lib/utils/format';
	import { isScid, parseScid } from '$lib/utils/scid';

	interface Result {
		type: string;
		title: string;
		sub: string;
		facts: { k: string; v: string }[];
	}

	let query = $state('');
	let result = $state<Result | null>(null);
	let busy = $state(false);

	$effect(() => {
		if (graphNodeCount.isEmpty && !graphNodeCount.loading) void graphNodeCount.refresh();
		if (graphChannelCount.isEmpty && !graphChannelCount.loading) void graphChannelCount.refresh();
		if (channels.isEmpty && !channels.loading) void channels.refresh();
		if (nodeInfo.isEmpty && !nodeInfo.loading) void nodeInfo.refresh();
	});

	const edges = $derived(egoEdges(channels.data ?? []));
	const ours = $derived(visibilityCounts(edges));

	function edgesTo(peerId: string): EgoEdge[] {
		return edges.filter((edge) => edge.peerId.toLowerCase() === peerId.toLowerCase());
	}

	function privateResult(peerId: string, known: EgoEdge[]): Result {
		return {
			type: 'private channel',
			title: aliases.get(peerId),
			sub: 'Known only to this node. Not in the public gossip graph.',
			facts: known.map((edge) => ({
				k: edge.scid,
				v: prefs.withUnit(edge.capacitySats)
			}))
		};
	}

	const counter = (r: { data?: number; loading: boolean; error: string | null }) =>
		r.data !== undefined ? r.data.toLocaleString('en-US') : r.error ? '—' : '…';

	async function search() {
		const q = query.trim();
		if (!q || busy) return;
		busy = true;
		const api = requireClient().api;
		try {
			if (isScid(q)) {
				const res = await api.graphGetChannel({ shortChannelId: parseScid(q)! });
				const c = res.channel;
				if (!c) return (result = notFound());
				const a = c.oneToTwo;
				const b = c.twoToOne;
				const dir =
					a?.enabled && b?.enabled
						? 'both enabled'
						: a?.enabled
							? 'one → two only'
							: b?.enabled
								? 'two → one only'
								: 'disabled';
				result = {
					type: 'channel',
					title: `Channel ${q}`,
					sub: `${truncateId(c.nodeOne, 10, 3)} ⟷ ${truncateId(c.nodeTwo, 10, 3)}`,
					facts: [
						{
							k: 'Capacity',
							v: c.capacitySats !== undefined ? prefs.withUnit(c.capacitySats) : 'unknown'
						},
						{ k: 'Base fee', v: `${(a?.fees?.baseMsat ?? 0).toLocaleString('en-US')} msat` },
						{
							k: 'Fee rate',
							v: `${(a?.fees?.proportionalMillionths ?? 0).toLocaleString('en-US')} ppm`
						},
						{ k: 'CLTV delta', v: String(a?.cltvExpiryDelta ?? '—') },
						{ k: 'Last update', v: relativeTime(Math.max(a?.lastUpdate ?? 0, b?.lastUpdate ?? 0)) },
						{ k: 'Direction', v: dir }
					]
				};
			} else if (/^0[23][0-9a-f]{64}$/i.test(q)) {
				const id = q.toLowerCase();
				const known = edgesTo(id);
				if (known.length && known.every((edge) => edge.visibility === 'private')) {
					return (result = privateResult(id, known));
				}
				const res = await api.graphGetNode({ nodeId: id });
				const n = res.node;
				if (!n) return (result = notFound());
				const ann = n.announcementInfo;
				const features = Object.values(ann?.features ?? {});
				result = {
					type: 'node',
					title: ann?.alias?.trim() || 'Unannounced node',
					sub: q.toLowerCase(),
					facts: [
						{ k: 'Channels', v: n.channels.length.toLocaleString('en-US') },
						{
							k: 'Addresses',
							v: ann
								? `${ann.addresses.length}${ann.addresses.length ? ` (${ann.addresses.slice(0, 2).join(', ')})` : ''}`
								: '—'
						},
						{
							k: 'Features',
							v: features.length
								? `${features.length}: ${features
										.map((f) => f.name)
										.slice(0, 6)
										.join(', ')}`
								: '—'
						},
						{ k: 'Last announce', v: ann ? relativeTime(ann.lastUpdate) : '—' },
						{ k: 'Color', v: ann?.rgb ? `#${ann.rgb}` : '—' }
					]
				};
			} else {
				result = notFound();
			}
		} catch (e) {
			result = { type: 'error', title: 'Lookup failed', sub: describeError(e), facts: [] };
		} finally {
			busy = false;
		}
	}

	const notFound = (): Result => ({
		type: 'not found',
		title: 'No match in graph',
		sub: 'Enter a 66-char node id or scid like 861023x1204x0',
		facts: []
	});
</script>

<div class="col">
	<div class="stats">
		<StatCard big label="Known nodes" value={counter(graphNodeCount)} />
		<StatCard big label="Known channels" value={counter(graphChannelCount)} />
		<StatCard big label="Our public" value={String(ours.public)} />
		<StatCard big label="Our private" value={String(ours.private)} />
		<StatCard
			big
			label="Last RGS sync"
			value={relativeTime(nodeInfo.data?.latestRgsSnapshotTimestamp)}
		/>
	</div>
	<Card padding="8px 12px 16px">
		<div class="legend">
			<span><i class="swatch public"></i> Public · announced</span>
			<span><i class="swatch private"></i> Private · internal</span>
		</div>
		{#if edges.length}
			<NetworkGraph
				selfLabel={nodeInfo.data?.nodeAlias?.trim() || 'This node'}
				{edges}
				label={(id) => aliases.get(id)}
				onselect={(id) => {
					query = id;
					void search();
				}}
			/>
		{:else}
			<div class="empty">{channels.loading ? 'Loading channels…' : 'No channels yet.'}</div>
		{/if}
	</Card>
	<Card padding="16px 20px">
		<div class="search">
			<Input
				bind:value={query}
				mono
				placeholder="node id (02…/03…) or short channel id (861023x1204x0)"
				onkeydown={(e) => e.key === 'Enter' && search()}
			/>
			<Button variant="dark" size="lg" onclick={search} disabled={busy}>Look up</Button>
		</div>
	</Card>
	{#if result}
		<Card padding="20px">
			<Caption size={10.5}>{result.type}</Caption>
			<div class="title">{result.title}</div>
			<div class="sub">{result.sub}</div>
			{#if result.facts.length}
				<div class="facts">
					{#each result.facts as f (f.k)}<KV k={f.k} v={f.v} fact />{/each}
				</div>
			{/if}
		</Card>
	{/if}
</div>

<style>
	.col {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 12px;
	}
	.search {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.search :global(.input) {
		flex: 1;
		min-width: 260px;
		width: auto;
	}
	.title {
		font-weight: 700;
		font-size: 17px;
		margin-top: 4px;
	}
	.sub {
		font-family: var(--font-mono);
		font-size: 11.5px;
		color: var(--muted);
		margin-top: 4px;
		word-break: break-all;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
		gap: 8px;
		margin-top: 14px;
	}
	.legend {
		display: flex;
		gap: 16px;
		padding: 8px 8px 0;
		font-size: 12px;
		color: var(--muted);
	}
	.swatch {
		display: inline-block;
		width: 18px;
		height: 0;
		border-top: 2px solid var(--green);
		margin-right: 6px;
		vertical-align: middle;
	}
	.swatch.private {
		border-top-color: var(--amber);
		border-top-style: dashed;
	}
	.empty {
		padding: 28px 12px;
		color: var(--muted);
		font-size: 13px;
	}
</style>
