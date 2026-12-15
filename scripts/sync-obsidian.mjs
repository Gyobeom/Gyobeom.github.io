import fs from 'node:fs';
import path from 'node:path';

const OBSIDIAN_BLOG_ROOT = String.raw`C:\Users\ikisc\OneDrive\문서\Dev\기술블로그`;
const SOURCE_DIRS = [
  path.join(OBSIDIAN_BLOG_ROOT, '발행완료'),
  path.join(OBSIDIAN_BLOG_ROOT, '초안'),
];
const OBSIDIAN_ASSETS = path.join(OBSIDIAN_BLOG_ROOT, '_assets');

const BLOG_CONTENT_DIR = path.resolve('src/content/blog');
const PUBLIC_IMAGES_DIR = path.resolve('public/images');

fs.mkdirSync(BLOG_CONTENT_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_IMAGES_DIR, { recursive: true });

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { meta: {}, body: normalized };
  const end = normalized.indexOf('\n---', 4);
  if (end === -1) return { meta: {}, body: normalized };
  const fmText = normalized.slice(4, end);
  const body = normalized.slice(end + 4).replace(/^\n+/, '');
  const meta = {};
  for (const line of fmText.split('\n')) {
    const m = line.match(/^([a-zA-Z0-9_가-힣-]+):\s*(.+)$/);
    if (!m) continue;
    const key = m[1].trim();
    let val = m[2].trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      meta[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return { meta, body };
}

function cleanBody(body) {
  let out = body;
  // Remove leading H1 (Astro renders title from frontmatter)
  out = out.replace(/^#\s+.+\n+/, '');
  // Remove Obsidian publishing memo callout block
  out = out.replace(/^>\s*\[!tip\]\s*발행 메모[\s\S]*?(?:\n---\n|\n\n)/m, '');
  // Remove internal Obsidian knowledge links section at bottom
  out = out.replace(/\n---\s*\n##\s*🔗\s*관련 내 지식 노트[\s\S]*$/m, '');
  // Copy & convert Obsidian image embeds ![[filename.png]]
  out = out.replace(/!\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g, (_, imgName) => {
    const cleanName = imgName.trim();
    const src = path.join(OBSIDIAN_ASSETS, cleanName);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(PUBLIC_IMAGES_DIR, cleanName));
    }
    return `![${cleanName.replace(/\.[^.]+$/, '')}](/images/${cleanName})`;
  });
  // Convert remaining [[Note|Alias]] or [[Note]] to plain text
  out = out.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2');
  out = out.replace(/\[\[([^\]]+)\]\]/g, '$1');
  return out.trim() + '\n';
}

function extractDescription(body) {
  for (const line of body.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('!') || t.startsWith('*[') || t.startsWith('```') || t.startsWith('>')) {
      continue;
    }
    const plain = t.replace(/\*\*/g, '').replace(/`/g, '');
    if (plain.length >= 25) return plain.slice(0, 140) + (plain.length > 140 ? '…' : '');
  }
  return '';
}

let synced = 0;
for (const dir of SOURCE_DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const raw = fs.readFileSync(path.join(dir, file), 'utf-8');
    const { meta, body } = parseFrontmatter(raw);
    if (!meta.title) continue;

    const cleaned = cleanBody(body);
    const desc = meta.description || extractDescription(cleaned);
    const date = meta.date || file.slice(0, 10);
    const tags = Array.isArray(meta.tags) ? meta.tags.filter((t) => t !== '기술블로그') : [];

    const outFrontmatter = [
      '---',
      `title: ${JSON.stringify(meta.title)}`,
      `description: ${JSON.stringify(desc)}`,
      `date: ${date}`,
      `tags: [${tags.map((t) => JSON.stringify(t)).join(', ')}]`,
      '---',
      '',
    ].join('\n');

    const slug = file.replace(/\.md$/, '').replace(/\s+/g, '-');
    fs.writeFileSync(path.join(BLOG_CONTENT_DIR, `${slug}.md`), outFrontmatter + cleaned, 'utf-8');
    synced++;
    console.log(`Synced: ${file} -> src/content/blog/${slug}.md`);
  }
}
console.log(`Total synced posts: ${synced}`);
