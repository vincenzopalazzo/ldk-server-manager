<script lang="ts">
	import type { GraphAction, Scene, SceneNode } from '$lib/domain/network';

	let { scene, onaction }: { scene: Scene; onaction: (action: GraphAction) => void } = $props();

	const origin = $derived(scene.nodes.find((node) => node.kind === 'self') ?? { x: 0, y: 0 });

	function fire(action: GraphAction, event: MouseEvent | KeyboardEvent) {
		event.stopPropagation();
		onaction(action);
	}

	function onkey(action: GraphAction, event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') fire(action, event);
	}

	function away(node: SceneNode, dist: number) {
		const dx = node.x - origin.x;
		const dy = node.y - origin.y;
		const len = Math.hypot(dx, dy) || 1;
		return {
			x: node.x + (dx / len) * dist,
			y: node.y + (dy / len) * dist,
			anchor: (Math.abs(dx) < 10 ? 'middle' : dx > 0 ? 'start' : 'end') as
				'start' | 'middle' | 'end'
		};
	}

	function shortName(label: string): string {
		const head = label.split('…')[0] ?? label;
		return head.length > 6 ? head.slice(0, 6) : head;
	}

	function nodeClass(node: SceneNode): string {
		return `node ${node.kind}${node.visibility === 'private' ? ' private' : ''}`;
	}

	function actionFor(node: SceneNode): GraphAction | null {
		if ((node.kind === 'peer' || node.kind === 'far') && node.nodeId) {
			return { type: 'lookup', nodeId: node.nodeId };
		}
		if (node.kind === 'unloaded' && node.ownerId)
			return { type: 'load-edges', nodeId: node.ownerId };
		if (node.kind === 'ghost' && node.ownerId && node.scid !== undefined) {
			return { type: 'resolve', ownerId: node.ownerId, scid: node.scid };
		}
		if (node.kind === 'more' && node.ownerId) return { type: 'more', ownerId: node.ownerId };
		return null;
	}
</script>

<svg
	class="graph"
	viewBox="0 0 {scene.width} {scene.height}"
	role="img"
	aria-label="Our channels and the first friend-of-a-friend ring. A plus opens the next hop. The drawing stops at hop 3."
>
	{#each scene.edges as edge (edge.key)}
		<line
			x1={edge.x1}
			y1={edge.y1}
			x2={edge.x2}
			y2={edge.y2}
			class="edge"
			class:private={edge.kind === 'private'}
			class:unloaded={edge.kind === 'unloaded'}
		/>
	{/each}

	{#snippet body(node: SceneNode)}
		<title>{node.title}</title>
		{#if node.kind === 'self'}
			<circle cx={node.x} cy={node.y} r="28" />
			<text class="name" x={node.x} y={node.y + 46} text-anchor="middle">{node.label}</text>
		{:else if node.kind === 'peer'}
			<circle cx={node.x} cy={node.y} r="16" />
			<text class="name" x={node.x} y={node.y + 28} text-anchor="middle">{node.label}</text>
		{:else if node.kind === 'far'}
			{@const at = away(node, 18)}
			<circle cx={node.x} cy={node.y} r="13" />
			<text class="name" x={at.x} y={at.y} text-anchor={at.anchor}>{shortName(node.label)}</text>
		{:else if node.kind === 'ghost'}
			<circle cx={node.x} cy={node.y} r="11" />
		{:else}
			<circle cx={node.x} cy={node.y} r="11" />
			<text class="mark" x={node.x} y={node.y} text-anchor="middle" dominant-baseline="central"
				>{node.label}</text
			>
		{/if}
	{/snippet}

	{#each scene.nodes as node (node.key)}
		{@const action = actionFor(node)}
		{#if action}
			<g
				class={nodeClass(node)}
				role="button"
				tabindex="0"
				onclick={(event) => fire(action, event)}
				onkeydown={(event) => onkey(action, event)}
			>
				{@render body(node)}
			</g>
		{:else}
			<g class={nodeClass(node)}>
				{@render body(node)}
			</g>
		{/if}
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
	.edge.unloaded {
		stroke: var(--muted);
		stroke-width: 1.5;
		stroke-dasharray: 3 4;
	}
	.node.self circle {
		fill: var(--ink);
	}
	.name {
		fill: var(--muted);
		font-size: 11px;
		font-family: var(--font-sans);
		pointer-events: none;
	}
	.node.self .name {
		fill: var(--ink);
		font-weight: 600;
	}
	.node.peer circle,
	.node.far circle {
		fill: var(--greenbg);
		stroke: var(--green);
		stroke-width: 2;
		cursor: pointer;
	}
	.node.private circle {
		fill: var(--amberbg);
		stroke: var(--amber);
		stroke-dasharray: 4 3;
	}
	.node.ghost circle,
	.node.unloaded circle,
	.node.more circle,
	.node.empty circle {
		fill: var(--card, var(--soft));
		stroke: var(--muted);
		stroke-width: 1.5;
		stroke-dasharray: 3 3;
	}
	.node.ghost circle,
	.node.unloaded circle,
	.node.more circle {
		cursor: pointer;
	}
	.mark {
		fill: var(--muted);
		font-size: 10px;
		font-family: var(--font-sans);
		font-weight: 600;
		pointer-events: none;
	}
</style>
