import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, safeHref } from './markdown';

describe('parseMarkdown', () => {
	it('keeps a plain reply as one paragraph, with a break per line', () => {
		expect(parseMarkdown('Balance: 1 sats\nChannels: 3')).toEqual([
			{
				type: 'p',
				lines: [
					[{ type: 'text', text: 'Balance: 1 sats' }],
					[{ type: 'text', text: 'Channels: 3' }]
				]
			}
		]);
	});

	it('formats the marks an assistant reply actually uses', () => {
		const [list, fence] = parseMarkdown('- **local** 271,818\n- peer `02ab`\n\n```\nlnbc1\n```');
		expect(list).toEqual({
			type: 'ul',
			items: [
				[
					{ type: 'strong', children: [{ type: 'text', text: 'local' }] },
					{ type: 'text', text: ' 271,818' }
				],
				[
					{ type: 'text', text: 'peer ' },
					{ type: 'code', text: '02ab' }
				]
			]
		});
		expect(fence).toEqual({ type: 'pre', text: 'lnbc1' });
		expect(parseMarkdown('```bolt11\nlnbc1\n```')).toEqual([{ type: 'pre', text: 'lnbc1' }]);
	});

	it('does not treat underscores in an id as emphasis', () => {
		expect(parseInline('user_channel_id')).toEqual([{ type: 'text', text: 'user_channel_id' }]);
	});

	it('links only http(s), and leaves a javascript: URL as text', () => {
		expect(safeHref('javascript:alert(1)')).toBeNull();
		expect(parseInline('[node](javascript:alert(1))')).toEqual([
			{ type: 'text', text: '[node](javascript:alert(1))' }
		]);
		expect(parseInline('[docs](https://example.com/a)')).toEqual([
			{
				type: 'link',
				href: 'https://example.com/a',
				children: [{ type: 'text', text: 'docs' }]
			}
		]);
	});

	it('treats an unclosed fence as code, so a streaming reply does not flash raw ticks', () => {
		expect(parseMarkdown('```\nlnbc')).toEqual([{ type: 'pre', text: 'lnbc' }]);
	});
});
