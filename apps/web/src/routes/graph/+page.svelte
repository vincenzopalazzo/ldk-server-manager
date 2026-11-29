<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { Button, Caption, Card, Input, KV, StatCard } from '@ldk-server-manager/ui';
	import NetworkGraph from '$lib/components/NetworkGraph.svelte';
	import { requireClient } from '$lib/api/client.svelte';
	import {
		EXPANSION_PAGE,
		egoEdges,
		hiddenCount,
		layoutScene,
		otherEnd,
		scidKey,
		visibilityCounts,
		type EgoEdge,
		type Expansion,
		type GraphAction
	} from '$lib/domain/network';
	import { aliases } from '$lib/state/aliases.svelte';
	import { graphChannelCount, graphNodeCount } from '$lib/state/graph.svelte';
	import { channels, nodeInfo } from '$lib/state/node.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import { describeError, retryTransient } from '$lib/state/resource.svelte';
	import { relativeTime, truncateId } from '$lib/utils/format';
	import { formatScid, isScid, parseScid } from '$lib/utils/scid';

	interface Result {
		type: string;
		title: string;
		sub: string;
		facts: { k: string; v: string }[];
	}

	let query = $state('');
	let result = $state<Result | null>(null);
	let busy = $state(false);
	let expansions = $state<Record<string, Expansion>>({});
	/** Channel ids from an explicit load. Not drawn, and not deeply tracked: the list can be tens of thousands. */
	let graphIds = $state.raw<bigint[]>([]);
	let graphCloud = $state<{
		status: 'idle' | 'loading' | 'ready' | 'error';
		shown: number;
		opened: Record<string, [string, string]>;
		error?: string;
	}>({ status: 'idle', shown: 0, opened: {} });
	const inflight = new SvelteSet<string>();

	$effect(() => {
		if (graphNodeCount.isEmpty && !graphNodeCount.loading) void graphNodeCount.refresh();
		if (graphChannelCount.isEmpty && !graphChannelCount.loading) void graphChannelCount.refresh();
		if (channels.isEmpty && !channels.loading) void channels.refresh();
		if (nodeInfo.isEmpty && !nodeInfo.loading) void nodeInfo.refresh();
	});

	const edges = $derived(egoEdges(channels.data ?? []));
	const ours = $derived(visibilityCounts(edges));
	const pulled = $derived(
		Object.entries(graphCloud.opened).map(([key, ends]) => ({ scid: BigInt(key), ends }))
	);
	const scene = $derived(
		layoutScene({
			selfId: nodeInfo.data?.nodeId ?? '',
			selfLabel: nodeInfo.data?.nodeAlias?.trim() || 'This node',
			edges,
			expansions,
			pulled,
			label: (id) => aliases.get(id)
		})
	);
	const graphHidden = $derived(hiddenCount(graphIds.length, graphCloud.shown));

	$effect(() => {
		for (const id of new Set(edges.map((edge) => edge.peerId.toLowerCase()))) void loadEdges(id);
	});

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

	async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
		let next = 0;
		async function worker() {
			while (next < items.length) {
				const item = items[next++];
				await fn(item);
			}
		}
		await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
	}

	async function farEnd(ownerId: string, scid: bigint): Promise<string | null> {
		try {
			const res = await retryTransient(() =>
				requireClient().api.graphGetChannel({ shortChannelId: scid })
			);
			return res.channel ? otherEnd(res.channel, ownerId).toLowerCase() : null;
		} catch {
			return null;
		}
	}

	async function loadEdges(nodeId: string) {
		const id = nodeId.toLowerCase();
		const current = expansions[id];
		if (
			current?.status === 'loading' ||
			current?.status === 'ready' ||
			current?.status === 'missing'
		) {
			return;
		}
		const guard = `edges:${id}`;
		if (inflight.has(guard)) return;
		inflight.add(guard);
		expansions = { ...expansions, [id]: { status: 'loading', resolved: {}, shown: 0 } };
		try {
			const res = await retryTransient(() => requireClient().api.graphGetNode({ nodeId: id }));
			const scids = res.node?.channels ?? [];
			if (!res.node) {
				expansions = {
					...expansions,
					[id]: { status: 'missing', resolved: {}, shown: 0, scids: [] }
				};
				return;
			}
			const shown = Math.min(EXPANSION_PAGE, scids.length);
			const resolved: Record<string, string> = {};
			await mapPool(scids.slice(0, shown), 4, async (scid) => {
				const far = await farEnd(id, scid);
				if (far) resolved[scidKey(scid)] = far;
			});
			expansions = { ...expansions, [id]: { status: 'ready', scids, resolved, shown } };
		} catch (e) {
			expansions = { ...expansions, [id]: { status: 'error', resolved: {}, shown: 0 } };
			result = {
				type: 'error',
				title: 'Could not load public edges',
				sub: describeError(e),
				facts: []
			};
		} finally {
			inflight.delete(guard);
		}
	}

	async function showMore(nodeId: string) {
		const id = nodeId.toLowerCase();
		const exp = expansions[id];
		if (!exp?.scids || exp.status !== 'ready') return;
		const guard = `more:${id}`;
		if (inflight.has(guard)) return;
		inflight.add(guard);
		try {
			const next = Math.min(exp.scids.length, exp.shown + EXPANSION_PAGE);
			const added: Record<string, string> = {};
			await mapPool(exp.scids.slice(exp.shown, next), 4, async (scid) => {
				const far = await farEnd(id, scid);
				if (far) added[scidKey(scid)] = far;
			});
			const current = expansions[id];
			if (!current) return;
			expansions = {
				...expansions,
				[id]: { ...current, shown: next, resolved: { ...current.resolved, ...added } }
			};
		} finally {
			inflight.delete(guard);
		}
	}

	async function resolveEdge(ownerId: string, scid: bigint) {
		const id = ownerId.toLowerCase();
		const key = scidKey(scid);
		if (expansions[id]?.resolved[key]) return;
		const far = await farEnd(id, scid);
		if (!far) return;
		const current = expansions[id];
		if (!current) return;
		expansions = {
			...expansions,
			[id]: { ...current, resolved: { ...current.resolved, [key]: far } }
		};
	}

	async function loadGraph() {
		if (graphCloud.status === 'loading' || graphCloud.status === 'ready') return;
		graphCloud = { ...graphCloud, status: 'loading', error: undefined };
		try {
			const res = await retryTransient(() => requireClient().api.graphListChannels());
			graphIds = res.shortChannelIds;
			graphCloud = {
				status: 'ready',
				shown: Math.min(EXPANSION_PAGE, graphIds.length),
				opened: {}
			};
		} catch (e) {
			graphCloud = { ...graphCloud, status: 'error', error: describeError(e) };
		}
	}

	async function openGraphChannel(scid: bigint) {
		const key = scidKey(scid);
		if (graphCloud.opened[key]) return;
		try {
			const res = await retryTransient(() =>
				requireClient().api.graphGetChannel({ shortChannelId: scid })
			);
			if (!res.channel) return;
			graphCloud = {
				...graphCloud,
				opened: {
					...graphCloud.opened,
					[key]: [res.channel.nodeOne.toLowerCase(), res.channel.nodeTwo.toLowerCase()]
				}
			};
		} catch (e) {
			result = {
				type: 'error',
				title: 'Could not open that channel',
				sub: describeError(e),
				facts: []
			};
		}
	}

	function onGraph(action: GraphAction) {
		if (action.type === 'lookup') {
			query = action.nodeId;
			void search();
			return;
		}
		if (action.type === 'load-edges') void loadEdges(action.nodeId);
		else if (action.type === 'resolve') void resolveEdge(action.ownerId, action.scid);
		else if (action.type === 'more') void showMore(action.ownerId);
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
			<span><i class="swatch unloaded"></i> Not loaded</span>
		</div>
		<p class="hint">
			Friends of our friends are drawn. A + opens the next hop, and the drawing stops at hop 3. The
			gossip graph below is not loaded.
		</p>
		{#if channels.loading && !channels.data}
			<div class="empty">Loading channels…</div>
		{:else}
			<NetworkGraph {scene} onaction={onGraph} />
		{/if}
		<div class="cloud">
			<div>
				<div class="cloud-k">Public graph</div>
				<div class="cloud-v">
					{#if graphCloud.status === 'loading'}
						Loading channel ids…
					{:else if graphCloud.status === 'error'}
						{graphCloud.error}
					{:else if graphCloud.status === 'ready'}
						{graphIds.length.toLocaleString('en-US')} channels. An end is not loaded until you open it.
					{:else if graphChannelCount.data !== undefined}
						{graphChannelCount.data.toLocaleString('en-US')} channels · not loaded
					{:else}
						Not loaded
					{/if}
				</div>
			</div>
			{#if graphCloud.status === 'idle' || graphCloud.status === 'error'}
				<Button variant="outline" size="sm" onclick={loadGraph}>Load</Button>
			{/if}
		</div>
		{#if graphCloud.status === 'ready'}
			<div class="ghost-row">
				{#each graphIds.slice(0, graphCloud.shown) as scid (scidKey(scid))}
					<button
						class="ghost-chip"
						class:opened={graphCloud.opened[scidKey(scid)]}
						onclick={() => openGraphChannel(scid)}
					>
						{formatScid(scid)}
						<span>{graphCloud.opened[scidKey(scid)] ? 'in the drawing' : 'not loaded'}</span>
					</button>
				{/each}
				{#if graphHidden > 0}
					<button
						class="ghost-chip more"
						onclick={() =>
							(graphCloud.shown = Math.min(graphIds.length, graphCloud.shown + EXPANSION_PAGE))}
					>
						+{Math.min(graphHidden, EXPANSION_PAGE).toLocaleString('en-US')}
						<span>{graphHidden.toLocaleString('en-US')} not loaded</span>
					</button>
				{/if}
			</div>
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
	.swatch.unloaded {
		border-top-color: var(--muted);
		border-top-style: dashed;
	}
	.hint {
		margin: 6px 8px 0;
		font-size: 12px;
		color: var(--muted);
	}
	.cloud {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin: 8px 8px 0;
		padding: 10px 12px;
		border: 1px dashed var(--border);
		border-radius: 10px;
	}
	.cloud-k {
		font-size: 12px;
		font-weight: 600;
	}
	.cloud-v {
		font-size: 12px;
		color: var(--muted);
		margin-top: 2px;
	}
	.ghost-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding: 8px 8px 0;
	}
	.ghost-chip {
		border: 1px dashed var(--border);
		background: transparent;
		color: var(--muted);
		font-family: var(--font-mono);
		font-size: 11px;
		padding: 6px 8px;
		border-radius: 8px;
		cursor: pointer;
		text-align: left;
	}
	.ghost-chip span {
		display: block;
		font-family: var(--font-sans);
		font-size: 10px;
	}
	.ghost-chip.opened {
		border-style: solid;
		color: var(--ink);
	}
	.empty {
		padding: 28px 12px;
		color: var(--muted);
		font-size: 13px;
	}
</style>
