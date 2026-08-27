import { htmlToText, isHtmlEmpty, isSafeUrl, sanitizeHtml } from './sanitize-html';

/**
 * The sanitizer carries the weight here, so it is what is tested.
 *
 * These cases are the ones that actually turned up in the legacy content:
 * Word paste, Google Docs paste, and links whose scheme is not what it looks
 * like.
 */
describe('sanitizeHtml', () => {
  it('keeps the tags the consumers render', () => {
    const html = '<p>hello <strong>world</strong> and <em>others</em></p><ul><li>one</li></ul>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('drops a script tag and everything in it', () => {
    expect(sanitizeHtml('<p>a</p><script>alert(1)</script><p>b</p>')).toBe('<p>a</p><p>b</p>');
  });

  it('unwraps a disallowed tag but keeps its text', () => {
    expect(sanitizeHtml('<p><span style="color:red">kept</span></p>')).toBe('<p>kept</p>');
  });

  it('unwraps nested disallowed tags all the way down', () => {
    const word = '<div><span><font face="Calibri"><b>text</b></font></span></div>';
    expect(sanitizeHtml(word)).toBe('<b>text</b>');
  });

  it('strips Word conditional comments and namespaced tags', () => {
    const word = '<!--[if gte mso 9]><xml>junk</xml><![endif]--><p><o:p>real</o:p></p>';
    expect(sanitizeHtml(word)).toBe('<p>real</p>');
  });

  it('removes every attribute that is not on the allowlist', () => {
    const html = '<p class="x" style="color:red" onclick="steal()" dir="rtl">t</p>';
    expect(sanitizeHtml(html)).toBe('<p dir="rtl">t</p>');
  });

  it('keeps a normal link with its href', () => {
    const html = '<a href="https://retm.sa" title="home">retm</a>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('drops a javascript: href but keeps the text', () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">click</a>')).toBe('<a>click</a>');
  });

  it('drops an href obfuscated with control characters', () => {
    // Browsers ignore the newline when resolving the scheme; so must we.
    expect(sanitizeHtml('<a href="java\nscript:alert(1)">click</a>')).toBe('<a>click</a>');
  });

  it('drops a data: image but keeps the element', () => {
    const html = '<img src="data:text/html;base64,PHNjcmlwdD4=" alt="x">';
    expect(sanitizeHtml(html)).toBe('<img alt="x">');
  });

  it('forces rel on a link that opens a new tab', () => {
    const out = sanitizeHtml('<a href="https://x.test" target="_blank">x</a>');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('accepts extra tags passed by the caller', () => {
    const out = sanitizeHtml('<table><tr><td>c</td></tr></table>', {
      allow: { table: [], tbody: [], tr: [], td: [] },
    });
    expect(out).toBe('<table><tbody><tr><td>c</td></tr></tbody></table>');
  });

  it('returns empty for empty input', () => {
    expect(sanitizeHtml('')).toBe('');
  });
});

describe('isSafeUrl', () => {
  it('allows the schemes a link may use', () => {
    expect(isSafeUrl('https://x.test')).toBe(true);
    expect(isSafeUrl('http://x.test')).toBe(true);
    expect(isSafeUrl('mailto:a@b.test')).toBe(true);
    expect(isSafeUrl('tel:+966500000000')).toBe(true);
  });

  it('allows relative urls and fragments', () => {
    expect(isSafeUrl('/docs/a')).toBe(true);
    expect(isSafeUrl('#section')).toBe(true);
    expect(isSafeUrl('path/to:file')).toBe(true);
  });

  it('rejects scripting and data schemes', () => {
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('JavaScript:alert(1)')).toBe(false);
    expect(isSafeUrl('vbscript:msgbox')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>')).toBe(false);
  });

  it('rejects an empty url', () => {
    expect(isSafeUrl('   ')).toBe(false);
  });
});

describe('isHtmlEmpty', () => {
  it('treats the leftovers of a cleared contenteditable as empty', () => {
    // This is the case that matters: `Validators.required` has to agree with
    // what the box looks like.
    expect(isHtmlEmpty('')).toBe(true);
    expect(isHtmlEmpty('<br>')).toBe(true);
    expect(isHtmlEmpty('<p></p>')).toBe(true);
    expect(isHtmlEmpty('<p><br></p>')).toBe(true);
    expect(isHtmlEmpty('<p>&nbsp;</p>')).toBe(true);
  });

  it('treats real text as content', () => {
    expect(isHtmlEmpty('<p>a</p>')).toBe(false);
  });

  it('treats an image with no text as content', () => {
    expect(isHtmlEmpty('<p><img src="https://x.test/a.png"></p>')).toBe(false);
  });
});

describe('htmlToText', () => {
  it('reads the text out of markup', () => {
    expect(htmlToText('<p>a <b>b</b></p>')).toBe('a b');
  });
});
