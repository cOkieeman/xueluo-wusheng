import type { StorySourceLoader } from "@xueluo/contracts/ports";
import { charactersPath, manualPath, originalPath, sourceInventory } from "./manifest.js";
export * from "./manifest.js";

type Book = typeof manualPath | typeof charactersPath;
export interface SourceSection {
  path: Book;
  title: string;
  depth: number;
  line: number;
  anchor?: string;
  start: number;
  end: number;
}

function indexChapters(path: Book, text: string) {
  const sections: SourceSection[] = [];
  const open: SourceSection[] = [];
  let line = 0;
  let offset = 0;
  let anchor: string | undefined;
  for (const row of text.split("\n")) {
    line += 1;
    const heading = /^(#{1,6}) +(.+?)\r?$/.exec(row);
    const marker = /^<a id="([^"]+)"><\/a>\s*$/.exec(row);
    if (marker) anchor = marker[1];
    else if (heading) {
      const depth = heading[1]!.length;
      while (open.length && open[open.length - 1]!.depth >= depth) open.pop()!.end = offset;
      const section: SourceSection = { path, depth, title: heading[2]!, line, start: offset, end: text.length };
      if (anchor) section.anchor = anchor;
      anchor = undefined;
      sections.push(section);
      open.push(section);
    } else if (row.trim()) anchor = undefined;
    offset += row.length + 1;
  }
  return { text, sections };
}

function indexOriginal(text: string) {
  type Entry = { id: number; order: number; start: number; bodyStart: number; end: number; chunk: string };
  const entries = new Map<number, Entry>();
  const order: Entry[] = [];
  let previous: Entry | undefined;
  let chunk = "";
  for (const match of text.matchAll(/^(?:## \[(\d+)\]|<a id="(chunk-\d+)"><\/a>)\r?$/gm)) {
    if (previous) previous.end = match.index!;
    previous = undefined;
    if (match[2]) { chunk = match[2]; continue; }
    const id = Number(match[1]);
    if (!chunk || entries.has(id)) throw new Error("INVALID_STORY_SOURCE");
    previous = { id, order: order.length, start: match.index!, bodyStart: match.index! + match[0].length + 1, end: text.length, chunk };
    entries.set(id, previous);
    order.push(previous);
  }
  return { text, entries, order };
}

// Failed reads are evicted so a temporarily unavailable asset can be retried.
function lazy<T>(read: () => Promise<T>) {
  let result: Promise<T> | undefined;
  return () => (result ??= read().catch(() => { result = undefined; throw new Error("STORY_SOURCE_UNAVAILABLE"); }));
}

export function createStoryIndex(loader: StorySourceLoader) {
  const books = {
    [manualPath]: lazy(async () => indexChapters(manualPath, await loader.readText(manualPath))),
    [charactersPath]: lazy(async () => indexChapters(charactersPath, await loader.readText(charactersPath))),
  };
  const original = lazy(async () => indexOriginal(await loader.readText(originalPath)));

  async function section(path: Book, headingOrAnchor: string) {
    const book = await books[path]();
    const found = book.sections.find(item => item.title === headingOrAnchor || item.anchor === headingOrAnchor);
    if (!found) throw new Error("STORY_SECTION_NOT_FOUND");
    return { ...found, text: book.text.slice(found.start, found.end).trimEnd() };
  }

  async function originalEntry(entry: number, neighbors = 1) {
    const book = await original();
    const direct = book.entries.get(entry);
    if (!direct || !Number.isInteger(neighbors) || neighbors < 0 || neighbors > 5) throw new RangeError("INVALID_STORY_ENTRY");
    return book.order.slice(Math.max(0, direct.order - neighbors), direct.order + neighbors + 1).map(found => {
      return { id: found.id, chunk: found.chunk, text: book.text.slice(found.start, found.end).trimEnd() };
    });
  }

  async function fixedIntro() {
    const raw = (await section(manualPath, "fixed-intro")).text;
    // Markdown specifies presentation. Keep the author's words, numbered paragraphs and blank lines.
    const quoted = raw.split(/\r?\n/).filter(line => line.startsWith(">"));
    if (quoted.length === 0) throw new Error("INVALID_STORY_SOURCE");
    return quoted.map(line => line.replace(/^> ?/, "").replace(/^## /, "").replace(/\*\*/g, "")).join("\n");
  }

  return {
    section, originalEntry, fixedIntro,
    async opening() { return { intro: await fixedIntro(), narration: gateOpening }; },
    async chapters(path: Book) { return (await books[path]()).sections.map(item => ({ ...item })); },
    async verifySourceFiles() {
      if (!loader.readBytes) throw new Error("STORY_BYTES_UNAVAILABLE");
      const results: { path: string; matches: boolean }[] = [];
      for (const entry of sourceInventory) {
        const bytes = await loader.readBytes(entry.path);
        const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
        const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
        results.push({ path: entry.path, matches: bytes.length === entry.size && entry.sha256 === sha256 });
      }
      return results;
    },
    async searchOriginal(keyword: string, limit = 8) {
      if (!keyword.trim() || keyword.length > 200 || !Number.isInteger(limit) || limit < 1 || limit > 40) throw new RangeError("INVALID_STORY_QUERY");
      const book = await original();
      const hits: { id: number; chunk: string }[] = [];
      let from = 0;
      while (hits.length < limit) {
        const match = book.text.indexOf(keyword, from);
        if (match < 0) break;
        // Map a literal hit to its indexed source entry, without allocating 117,621 substrings.
        let low = 0;
        let high = book.order.length;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          if (book.order[mid]!.start <= match) low = mid + 1;
          else high = mid;
        }
        const found = book.order[low - 1];
        from = match + keyword.length;
        if (found && match >= found.bodyStart && from <= found.end) {
          hits.push({ id: found.id, chunk: found.chunk });
          from = found.end;
        }
      }
      return hits;
    },
  };
}

export type StoryIndex = ReturnType<typeof createStoryIndex>;

// Player-facing rendition of 00 §5.1, first paragraph items 1–6, in source order.
// Only the introduction above is verbatim. This opening stops before a search or the optional tutorial.
export const gateOpening = [
  "顺治六年二月初十，傍晚。你叫方知宥，今年二十五岁，头一回来北京。城南永定门外，你随着队伍往前挪了一步。",
  "这些年你在南边替人抄书、写信，得空就写自己的《狮驼国》。上半部已经写完，还没刊印。听说京城书坊多，你想带稿子挨家问问，有没有哪家肯先印这半部。",
  "扬州城破那年，你和林翩翩分别，算来已经四年没见了。她如今在哪儿，你没有消息。往事偶尔掠过心头，也只是些零零碎碎的影子。",
  "《狮驼国》的手稿和你手抄的禁书《扬州十日记》分开收着。你穿一领有夹层的旧棉袍，行囊里有旧毡帽、秃笔、半块墨。盘缠够你暂住些日子，还留得出回南的路费。",
  "从山东地界过来，你身上就有些发热。风从领口钻进去，后颈一凉。你本打算进城先寻一家客栈睡一晚，等身上好些再去问书坊。",
  "门洞口支着一张查验桌。前面一人报了姓名、来处，守卫摆摆手，放他进去了。又一人走近，守卫问他烧了多久，昨夜在哪儿歇的，听罢叫他先靠到桌边等。你前头还有几个人，尚未轮到你。你想怎么做？",
].join("\n\n");
