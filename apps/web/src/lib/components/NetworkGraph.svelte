<script lang="ts">
	import { placePeers, type EgoEdge } from '$lib/domain/network';

	let {
		selfLabel,
		edges,
		label,
		onselect
	}: {
		selfLabel: string;
		edges: EgoEdge[];
		label: (id: string) => string;
		onselect?: (id: string) => void;
	} = $props();

	const cx = 320;
	const cy = 168;
	const peers = $derived(placePeers(edges, cx, cy, edges.length === 1 ? 108 : 124));
	const at = $derived(new Map(peers.map((peer) => [peer.id, peer])));

	function edgeKey(edge: EgoEdge, index: number): string {
		return `${edge.peerId}:${edge.scid}:${index}`;
	}
</script>

<svg
	class="graph"
	viewBox="0 0 640 336"
	role="img"
	aria-label="Our channels. Solid lines are public, dashed lines are private."
>
	{#each edges as edge, i (edgeKey(edge, i))}
		{@const peer = at.get(edge.peerId)}
		{#if peer}
			<line
				x1={cx}
				y1={cy}
				x2={peer.x}
				y2={peer.y}
				class="edge"
				class:private={edge.visibility === 'private'}
			/>
		{/if}
	{/each}

	<g class="self">
		<circle {cx} {cy} r="28" />
		<text x={cx} y={cy + 46} text-anchor="middle">{selfLabel}</text>
	</g>

	{#each peers as peer (peer.id)}
		<g
			class="peer"
			class:private={peer.visibility === 'private'}
			role="button"
			tabindex="0"
			onclick={() => onselect?.(peer.id)}
			onkeydown={(e) => e.key === 'Enter' && onselect?.(peer.id)}
		>
			<circle cx={peer.x} cy={peer.y} r="16" />
			<text x={peer.x} y={peer.y + 30} text-anchor="middle">{label(peer.id)}</text>
		</g>
	{/each}
</svg>

<style>
	.graph {
		width: 100%;
		height: auto;
		display: block;
	}
	.edge {
		stroke: var(--green);
		stroke-width: 2;
	}
	.edge.private {
		stroke: var(--amber);
		stroke-dasharray: 5 4;
	}
	.self circle {
		fill: var(--ink);
	}
	.self text,
	.peer text {
		fill: var(--muted);
		font-size: 11px;
		font-family: var(--font-sans);
	}
	.self text {
		fill: var(--ink);
		font-weight: 600;
	}
	.peer circle {
		fill: var(--greenbg);
		stroke: var(--green);
		stroke-width: 2;
		cursor: pointer;
	}
	.peer.private circle {
		fill: var(--amberbg);
		stroke: var(--amber);
		stroke-dasharray: 4 3;
	}
</style>
