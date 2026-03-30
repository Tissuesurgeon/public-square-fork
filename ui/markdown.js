import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.use({ gfm: true, breaks: true });

export function renderMarkdown(content) {
  const markdownHtml = marked.parse(content || '');
  return DOMPurify.sanitize(markdownHtml, { USE_PROFILES: { html: true } });
}
