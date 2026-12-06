import { describe, expect, it } from 'vitest';

import { cleanReportHtml, cleanStyle } from './report-html';

/**
 * The written report's own sanitizer. Its result is trusted as it stands, so
 * every way in that matters is pinned here: what a laboratory's form needs is
 * kept, and nothing that runs, loads or escapes the cell gets through.
 */
describe('cleaning a written report', () => {
  it('keeps the inline styles a printed form is built from', () => {
    const html = cleanReportHtml(
      '<table style="width:100%;border-collapse:separate;border-spacing:0 4px"><tr>' +
        '<td style="font-weight:bold;padding-left:20px">Colour</td>' +
        '<td><div style="border:1px solid #888;text-align:center;min-height:1.4em">Yellow</div></td>' +
        '</tr></table>',
    );
    const holder = document.createElement('div');
    holder.innerHTML = html;

    expect(holder.querySelector('table')!.getAttribute('style')).toContain('border-collapse: separate');
    expect(holder.querySelector('td')!.getAttribute('style')).toContain('padding-left: 20px');
    expect(holder.querySelector('div')!.getAttribute('style')).toContain('border: 1px solid #888');
    expect(holder.textContent).toBe('ColourYellow');
  });

  it('keeps the table and font attributes, and an embedded picture', () => {
    const pixel = 'data:image/png;base64,iVBORw0KGgo=';
    const html = cleanReportHtml(
      `<table border="1" cellpadding="4" width="100%"><tr><td colspan="2" align="center" bgcolor="#eee">` +
        `<font color="#c00" size="4">H</font><img src="${pixel}" alt=""></td></tr></table>`,
    );

    expect(html).toContain('border="1"');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('bgcolor="#eee"');
    expect(html).toContain('<font color="#c00" size="4">');
    expect(html).toContain(`src="${pixel}"`);
  });

  it('removes scripts, styles, frames and forms with everything inside them', () => {
    const html = cleanReportHtml(
      '<p>ok</p><script>alert(1)</script><style>p{color:red}</style><iframe src="https://x"></iframe>' +
        '<form><input value="x"><button>go</button></form><svg><script>alert(2)</script></svg>' +
        '<noscript><img src=x onerror=alert(3)></noscript><template><b>t</b></template>',
    );

    expect(html).toBe('<p>ok</p>');
  });

  it('drops every event handler and any address that runs or is not ours to load', () => {
    const html = cleanReportHtml(
      '<img src="x" onerror="alert(1)"><img src="javascript:alert(1)"><img src="http://plain/x.png">' +
        '<a href="javascript:alert(1)">a</a><a href="https://lab.example">b</a><p onclick="x()">c</p>',
    );

    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('http://plain');
    expect(html).toContain('href="https://lab.example"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('unwraps an unknown element and keeps its text', () => {
    expect(cleanReportHtml('<custom-box><b>value</b></custom-box>')).toBe('<b>value</b>');
  });

  it('drops comments and leaves plain text as text', () => {
    expect(cleanReportHtml('a<!-- note -->b &lt;i&gt;')).toBe('ab &lt;i&gt;');
  });

  it('keeps no class: a class in the app could place the text anywhere on screen', () => {
    expect(cleanReportHtml('<p class="fixed inset-0">x</p>')).toBe('<p>x</p>');
  });

  it('gives nothing back for nothing', () => {
    expect(cleanReportHtml('')).toBe('');
  });
});

describe('cleaning a style attribute', () => {
  it('keeps layout, colour, text and border declarations', () => {
    expect(cleanStyle('color:#000; background-color:#fafafa; font-size:13px; border-bottom:1px dashed #999; margin:0 4px; display:inline-block; print-color-adjust:exact')).toBe(
      'color: #000; background-color: #fafafa; font-size: 13px; border-bottom: 1px dashed #999; margin: 0 4px; display: inline-block; print-color-adjust: exact',
    );
  });

  it('keeps a font family whose quoted name holds a semicolon', () => {
    expect(cleanStyle('font-family:"A;B", serif; color:red')).toBe('font-family: "A;B", serif; color: red');
  });

  it('never lets the text leave its cell', () => {
    expect(cleanStyle('position:fixed; top:0; left:0; z-index:9999; transform:scale(9); color:red')).toBe('color: red');
  });

  it('refuses any value that could load or run something', () => {
    expect(cleanStyle('background:url(https://x/t.png); background-image:url(x)')).toBe('');
    expect(cleanStyle('width:expression(alert(1))')).toBe('');
    expect(cleanStyle('background:u\\72l(x)')).toBe('');
    expect(cleanStyle('background:ur/**/l(x)')).toBe('');
    expect(cleanStyle('background:image-set("x.png" 1x)')).toBe('');
    expect(cleanStyle('-moz-binding:url(x); behavior:url(x)')).toBe('');
  });

  it('ignores what is not a declaration', () => {
    expect(cleanStyle('nonsense; :red; color')).toBe('');
  });
});
