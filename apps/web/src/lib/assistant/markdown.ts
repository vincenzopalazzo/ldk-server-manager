/**
 * A small markdown subset for assistant replies.
 *
 * The model is untrusted, so this never emits HTML. It returns a tree the
 * drawer renders as elements. Only http(s) links become anchors. `_snake_case`
 * is left alone: node and channel ids use it, and treating `_` as emphasis
 * would split them.
 */

export type Inline =
	| { type: 'text'; text: string }
	| { type: 'strong'; children: Inline[] }
	| { type: 'em'; children: Inline[] }
	| { type: 'code'; text: string }
	| { type: 'link'; href: string; children: Inline[] };

export type Block =
	| { type: 'p'; lines: Inline[][] }
	| { type: 'h'; level: 1 | 2 | 3; children: Inline[] }
	| { type: 'ul'; items: Inline[][] }
	| { type: 'ol'; items: Inline[][] }
	| { type: 'pre'; text: string };

const FENCE_OPEN = /^```[A-Za-z0-9_-]*\s*$/;
const FENCE_CLOSE = /^```\s*$/;
const HEADING = /^(#{1,3})\s+(\S.*)$/;
const BULLET = /^[-*]\s+(\S.*)$/;
const ORDERED = /^\d+\.\s+(\S.*)$/;

export function parseMarkdown(src: string): Block[] {
	const lines = src.replace(/\r\n/g, '\n').split('\n');
	const blocks: Block[] = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i];
		if (line.trim() === '') {
			i++;
			continue;
		}

		if (FENCE_OPEN.test(line)) {
			const body: string[] = [];
			i++;
			while (i < lines.length && !FENCE_CLOSE.test(lines[i])) {
				body.push(lines[i]);
				i++;
			}
			if (i < lines.length) i++;
			blocks.push({ type: 'pre', text: body.join('\n') });
			continue;
		}

		const heading = HEADING.exec(line);
		if (heading) {
			blocks.push({
				type: 'h',
				level: heading[1].length as 1 | 2 | 3,
				children: parseInline(heading[2])
			});
			i++;
			continue;
		}

		const bullet = BULLET.exec(line);
		if (bullet) {
			const items: Inline[][] = [];
			while (i < lines.length) {
				const item = BULLET.exec(lines[i]);
				if (!item) break;
				items.push(parseInline(item[1]));
				i++;
			}
			blocks.push({ type: 'ul', items });
			continue;
		}

		const ordered = ORDERED.exec(line);
		if (ordered) {
			const items: Inline[][] = [];
			while (i < lines.length) {
				const item = ORDERED.exec(lines[i]);
				if (!item) break;
				items.push(parseInline(item[1]));
				i++;
			}
			blocks.push({ type: 'ol', items });
			continue;
		}

		const para: Inline[][] = [];
		while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines[i])) {
			para.push(parseInline(lines[i]));
			i++;
		}
		if (para.length) blocks.push({ type: 'p', lines: para });
	}

	return blocks;
}

function startsBlock(line: string): boolean {
	return FENCE_OPEN.test(line) || HEADING.test(line) || BULLET.test(line) || ORDERED.test(line);
}

/** http(s) only. A `javascript:` link is left as text. */
export function safeHref(raw: string): string | null {
	try {
		const url = new URL(raw);
		return url.protocol === 'http:' || url.protocol === 'https:' ? raw : null;
	} catch {
		return null;
	}
}

export function parseInline(src: string): Inline[] {
	const out: Inline[] = [];
	let i = 0;
	let text = '';

	const flush = () => {
		if (text) out.push({ type: 'text', text });
		text = '';
	};

	while (i < src.length) {
		if (src[i] === '`') {
			const end = src.indexOf('`', i + 1);
			if (end > i + 1) {
				flush();
				out.push({ type: 'code', text: src.slice(i + 1, end) });
				i = end + 1;
				continue;
			}
		}

		if (src.startsWith('**', i) || src.startsWith('__', i)) {
			const mark = src.slice(i, i + 2);
			const end = src.indexOf(mark, i + 2);
			if (end > i + 2) {
				flush();
				out.push({ type: 'strong', children: parseInline(src.slice(i + 2, end)) });
				i = end + 2;
				continue;
			}
		}

		if (src[i] === '*') {
			const end = src.indexOf('*', i + 1);
			if (end > i + 1 && src[end - 1] !== ' ') {
				flush();
				out.push({ type: 'em', children: parseInline(src.slice(i + 1, end)) });
				i = end + 1;
				continue;
			}
		}

		if (src[i] === '[') {
			const close = src.indexOf(']', i + 1);
			if (close > i + 1 && src[close + 1] === '(') {
				const end = src.indexOf(')', close + 2);
				if (end > close + 2) {
					const href = safeHref(src.slice(close + 2, end).trim());
					if (href) {
						flush();
						out.push({ type: 'link', href, children: parseInline(src.slice(i + 1, close)) });
						i = end + 1;
						continue;
					}
				}
			}
		}

		text += src[i];
		i++;
	}

	flush();
	return out;
}
