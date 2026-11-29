<script lang="ts">
	import { parseMarkdown, type Inline } from '$lib/assistant/markdown';

	let { text }: { text: string } = $props();
	const blocks = $derived(parseMarkdown(text));
</script>

{#snippet inlines(nodes: Inline[])}
	{#each nodes as node, i (i)}
		{#if node.type === 'text'}
			{node.text}
		{:else if node.type === 'strong'}
			<strong>{@render inlines(node.children)}</strong>
		{:else if node.type === 'em'}
			<em>{@render inlines(node.children)}</em>
		{:else if node.type === 'code'}
			<code>{node.text}</code>
		{:else if node.type === 'link'}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- http(s) only, checked by safeHref -->
			<a href={node.href} target="_blank" rel="noopener noreferrer"
				>{@render inlines(node.children)}</a
			>
		{/if}
	{/each}
{/snippet}

<div class="md">
	{#each blocks as block, bi (bi)}
		{#if block.type === 'p'}
			<p>
				{#each block.lines as line, i (i)}
					{#if i > 0}<br />{/if}
					{@render inlines(line)}
				{/each}
			</p>
		{:else if block.type === 'h'}
			{#if block.level === 1}
				<h3>{@render inlines(block.children)}</h3>
			{:else}
				<h4>{@render inlines(block.children)}</h4>
			{/if}
		{:else if block.type === 'ul'}
			<ul>
				{#each block.items as item, i (i)}
					<li>{@render inlines(item)}</li>
				{/each}
			</ul>
		{:else if block.type === 'ol'}
			<ol>
				{#each block.items as item, i (i)}
					<li>{@render inlines(item)}</li>
				{/each}
			</ol>
		{:else if block.type === 'pre'}
			<pre><code>{block.text}</code></pre>
		{/if}
	{/each}
</div>

<style>
	.md :global(p) {
		margin: 0;
	}
	.md :global(p + p),
	.md :global(ul),
	.md :global(ol),
	.md :global(pre),
	.md :global(h3),
	.md :global(h4) {
		margin: 8px 0 0;
	}
	.md :global(h3),
	.md :global(h4) {
		font-size: 13px;
		font-weight: 600;
		line-height: 1.35;
	}
	.md :global(ul),
	.md :global(ol) {
		padding-left: 18px;
	}
	.md :global(li + li) {
		margin-top: 2px;
	}
	.md :global(code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.92em;
		background: color-mix(in srgb, var(--ink) 8%, transparent);
		border-radius: 4px;
		padding: 0 4px;
	}
	.md :global(pre) {
		margin: 8px 0 0;
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--head);
		color: var(--headink);
		overflow-x: auto;
		white-space: pre;
	}
	.md :global(pre code) {
		background: none;
		padding: 0;
		color: inherit;
	}
	.md :global(a) {
		color: inherit;
		text-underline-offset: 2px;
	}
</style>
