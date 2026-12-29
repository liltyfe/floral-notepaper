import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { toString } from "mdast-util-to-string";
import rehypeSlug from "rehype-slug";
import rehypeKatex from "rehype-katex";
import katexCss from "katex/dist/katex.min.css?inline";
import newsprintCss from "./themes/newsprint.css?inline";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirm, message, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import "./Reader.css";

const filters = [{ name: "Markdown", extensions: ["md", "markdown"] }];
const themeKey = "markdown-reader-css";
const selectedThemeKey = "markdown-reader-theme";
const read = (path: string) => invoke<string>("read_external_file", { path });
const pageCss = `
  body { margin: 0; color: #28302e; font: 17px/1.8 Georgia, "Microsoft YaHei", serif; }
  #write { max-width: 76ch; margin: auto; padding: 32px clamp(20px, 5vw, 64px) 80px; overflow-wrap: anywhere; }
  h1, h2, h3 { line-height: 1.3; } h1 { font-size: 2em; }
  img { max-width: 100%; } pre, .katex-display { overflow-x: auto; }
  pre { background: #f3f4f1; padding: 14px; border-radius: 5px; }
  blockquote { margin-left: 0; border-left: 3px solid #c5d0c8; padding-left: 1em; }
  table { border-collapse: collapse; } td, th { border: 1px solid #ccc; padding: .35em .7em; }
`;

function Preview({
  content,
  path,
  theme,
  scale,
  onWheel,
}: {
  content: string;
  path: string;
  theme: string;
  scale: number;
  onWheel: (event: WheelEvent) => void;
}) {
  const [body, setBody] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const doc = body?.ownerDocument;
    doc?.addEventListener("wheel", onWheel, { passive: false });
    return () => doc?.removeEventListener("wheel", onWheel);
  }, [body, onWheel]);
  const documentContent = useMemo(
    () =>
      body && (
        <Markdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex, rehypeSlug]}
          components={{
            a: ({ href, children }) => (
              <a
                href={href}
                onClick={(e) => {
                  e.preventDefault();
                  if (href?.startsWith("#"))
                    body.ownerDocument.getElementById(href.slice(1))?.scrollIntoView();
                  else if (href && /^https?:\/\//i.test(href)) void openUrl(href);
                }}
              >
                {children}
              </a>
            ),
            img: ({ src, alt }) => {
              const folder = path.replace(/[^/\\]+$/, "");
              const relative = typeof src === "string" && !/^(?:[a-z]+:|\/|\\)/i.test(src);
              return (
                <img
                  alt={alt ?? ""}
                  src={relative && folder ? convertFileSrc(folder + src!) : src}
                />
              );
            },
          }}
        >
          {content}
        </Markdown>
      ),
    [body, content, path],
  );
  return (
    <>
      <iframe
        title="Markdown 预览"
        sandbox="allow-same-origin"
        srcDoc="<!doctype html><html><head><meta charset=utf-8></head><body></body></html>"
        onLoad={(event) => setBody(event.currentTarget.contentDocument?.body ?? null)}
      />
      {body &&
        createPortal(
          <>
            <style>{katexCss}</style>
            <style>{pageCss}</style>
            <style>{theme}</style>
            <article id="write" className="markdown-body" style={{ zoom: scale }}>
              {documentContent}
            </article>
          </>,
          body,
        )}
    </>
  );
}

export default function Reader() {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const documentPane = useRef<HTMLDivElement>(null);
  const [preferredWidth, setPreferredWidth] = useState(240);
  const [paneWidth, setPaneWidth] = useState(() => window.innerWidth);
  const dragOffset = useRef(0);
  useEffect(() => {
    const pane = documentPane.current;
    if (!pane) return;
    const observer = new ResizeObserver(([entry]) => setPaneWidth(entry.contentRect.width));
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  const maxOutlineWidth = Math.max(0, Math.floor(paneWidth - 208));
  const minOutlineWidth = Math.min(140, maxOutlineWidth);
  const clampWidth = (width: number) => Math.max(minOutlineWidth, Math.min(width, maxOutlineWidth));
  const outlineWidth = clampWidth(preferredWidth);
  const [path, setPath] = useState("");
  const [content, setContent] = useState("");
  const outline = useMemo(() => {
    const headings: { title: string; level: number; offset: number; id: string }[] = [];
    const occurrences = new Map<string, number>();
    if (outlineOpen) {
      const source = content.replace(/\r\n?/g, "\n");
      const tree = unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(source);
      visit(tree, "heading", (node) => {
        const title = toString(node) || "无标题";
        const key = JSON.stringify([node.depth, title]);
        const count = occurrences.get(key) ?? 0;
        occurrences.set(key, count + 1);
        headings.push({
          title,
          level: node.depth,
          offset: node.position!.start.offset!,
          id: key + count,
        });
      });
    }
    return headings;
  }, [content, outlineOpen]);
  function toggleHeading(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const visibleHeadings = useMemo(() => {
    let hiddenBelow = 7;
    return outline.flatMap((heading, index) => {
      if (heading.level > hiddenBelow) return [];
      const hasChildren = (outline[index + 1]?.level ?? 0) > heading.level;
      hiddenBelow = hasChildren && collapsed.has(heading.id) ? heading.level : 7;
      return [{ heading, index, hasChildren }];
    });
  }, [outline, collapsed]);
  function jumpToHeading(index: number) {
    const editor = documentPane.current?.querySelector("textarea");
    if (editor) {
      const offset = outline[index].offset;
      editor.focus();
      editor.setSelectionRange(offset, offset);
      // Focusing the new caret position also scrolls wrapped source lines into view.
      editor.blur();
      editor.focus();
      return;
    }
    const doc = documentPane.current?.querySelector("iframe")?.contentDocument;
    doc?.querySelectorAll("#write :is(h1,h2,h3,h4,h5,h6)")[index]?.scrollIntoView();
  }
  const [saved, setSaved] = useState("");
  const [editing, setEditing] = useState(true);
  const [zoomPercent, setZoomPercent] = useState(100);
  const targetZoom = useRef(100);
  const zoomFrame = useRef<number | null>(null);
  const onWheel = useCallback((event: WheelEvent) => {
    if (!event.ctrlKey || event.deltaY === 0) return;
    event.preventDefault();
    const change = Math.sign(event.deltaY) * 5;
    targetZoom.current = Math.max(60, Math.min(200, targetZoom.current - change));
    if (zoomFrame.current === null) {
      zoomFrame.current = requestAnimationFrame(() => {
        zoomFrame.current = null;
        setZoomPercent(targetZoom.current);
      });
    }
  }, []);
  useEffect(() => {
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
      zoomFrame.current = null;
    };
  }, [onWheel]);
  const [customCss, setCustomCss] = useState(() => localStorage.getItem(themeKey) ?? "");
  const [selectedTheme, setSelectedTheme] = useState(() => {
    const stored = localStorage.getItem(selectedThemeKey);
    if (stored === "default" || stored === "newsprint") return stored;
    return customCss ? "custom" : "default";
  });
  const themes: Record<string, string> = {
    default: "",
    newsprint: newsprintCss,
    custom: customCss,
  };
  const activeCss = themes[selectedTheme];
  const outlineCss = useMemo(() => {
    if (selectedTheme !== "custom" || !activeCss) return "";
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(activeCss);
    // Typora sets its palette on the document root. Give the isolated sidebar
    // its own copy without applying page-level layout to the desktop window.
    function adaptRules(rules: CSSRuleList) {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule) {
          if (rule.selectorText === ":root") rule.selectorText = ":scope";
          if (rule.selectorText.includes(".outline-expander")) {
            const glyph = rule.style.content.replace(/["']/g, "");
            if (glyph === "\uf0da" || glyph === "\uf0d7") {
              rule.style.content = glyph === "\uf0da" ? '"▸"' : '"▾"';
            }
          }
        } else if (rule instanceof CSSGroupingRule) {
          adaptRules(rule.cssRules);
        }
      }
    }
    adaptRules(sheet.cssRules);
    const rules = Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
    return `@scope (#document-outline) { ${rules} }`;
  }, [activeCss, selectedTheme]);
  function selectTheme(name: string) {
    localStorage.setItem(selectedThemeKey, name);
    setSelectedTheme(name);
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const dirty = content !== saved;
  const name = path.split(/[\\/]/).pop() || "未命名.md";

  async function perform(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const discard = () =>
    !dirty || confirm("放弃当前文档尚未保存的修改？", { title: "花笺", kind: "warning" });
  async function openFile(selected?: string) {
    const file = selected ?? (await open({ filters }));
    if (!file || !(await discard())) return;
    const text = await read(file);
    setContent(text);
    setSaved(text);
    setPath(file);
    setCollapsed(new Set());
    setEditing(false);
  }
  async function saveFile() {
    const file = path || (await save({ filters, defaultPath: "未命名.md" }));
    if (!file) return false;
    if (
      path &&
      (await read(path)) !== saved &&
      !(await confirm("磁盘上的文件已更改。覆盖这些更改？", { kind: "warning" }))
    )
      return false;
    const output = saved.includes("\r\n") ? content.replace(/\r?\n/g, "\r\n") : content;
    await invoke("save_external_file", { path: file, content: output });
    setContent(output);
    setPath(file);
    setSaved(output);
    return true;
  }
  async function importTheme() {
    const file = await open({ filters: [{ name: "CSS", extensions: ["css"] }] });
    if (!file) return;
    const css = await read(file);
    localStorage.setItem(themeKey, css);
    setCustomCss(css);
    selectTheme(css ? "custom" : "default");
  }
  async function mayClose() {
    if (!dirty) return true;
    const buttons = { yes: "保存并退出", no: "直接退出", cancel: "取消退出" };
    const choice = await message(`「${name}」有未保存的修改。是否保存后关闭窗口？`, {
      title: "未保存的修改",
      kind: "warning",
      buttons,
    });
    if (choice === buttons.yes || choice === "Yes") return saveFile();
    return choice === buttons.no || choice === "No";
  }
  const actions = useRef({ openFile, saveFile, mayClose });
  actions.current = { openFile, saveFile, mayClose };
  useEffect(() => {
    const win = getCurrentWindow();
    const startup = () =>
      perform(async () => {
        const file = await invoke<string | null>("take_startup_file");
        if (file) await actions.current.openFile(file);
      });
    const opened = listen("document-opened", startup);
    void opened.then(startup).catch((e) => setError(String(e)));
    const closing = win.onCloseRequested((event) => {
      event.preventDefault();
      void perform(async () => {
        if (await actions.current.mayClose()) await win.destroy();
      });
    });
    function key(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey)) return;
      const k = event.key.toLowerCase();
      if (k !== "o" && k !== "s") return;
      event.preventDefault();
      void perform(k === "s" ? actions.current.saveFile : actions.current.openFile);
    }
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      for (const sub of [opened, closing]) void sub.then((off) => off());
    };
  }, []);
  return (
    <main className="reader">
      <style>{outlineCss}</style>
      <header>
        <button
          aria-expanded={outlineOpen}
          aria-controls="document-outline"
          onClick={() => setOutlineOpen(!outlineOpen)}
        >
          大纲
        </button>
        <strong title={path}>
          {name}
          {dirty && " •"}
        </strong>
        <button disabled={busy} onClick={() => void perform(openFile)}>
          打开
        </button>
        <button disabled={busy} onClick={() => setEditing(!editing)}>
          {editing ? "预览" : "编辑"}
        </button>
        <button disabled={busy || (!dirty && !!path)} onClick={() => void perform(saveFile)}>
          保存
        </button>
        <button disabled={busy} onClick={() => void perform(importTheme)}>
          导入主题
        </button>
        <select
          aria-label="预览主题"
          title="预览主题"
          value={selectedTheme}
          onChange={(e) => selectTheme(e.target.value)}
        >
          <option value="default">默认主题</option>
          <option value="newsprint">Newsprint</option>
          {customCss && <option value="custom">自定义主题</option>}
        </select>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="document-pane" ref={documentPane}>
        <nav
          id="document-outline"
          data-theme={selectedTheme}
          aria-label="文档大纲"
          hidden={!outlineOpen}
          style={{ width: outlineWidth }}
        >
          <div id="typora-sidebar" className="outline-content">
            {outlineOpen && outline.length > 0 && (
              <select
                aria-label="按标题等级展开"
                value=""
                onChange={(event) => {
                  const level = Number(event.target.value);
                  setCollapsed(
                    new Set(
                      outline
                        .filter((heading, index) => {
                          const childLevel = outline[index + 1]?.level ?? 0;
                          return childLevel > heading.level && childLevel > level;
                        })
                        .map((heading) => heading.id),
                    ),
                  );
                }}
              >
                <option value="" disabled>
                  按等级展开
                </option>
                {[1, 2, 3, 4, 5, 6].map((level) => (
                  <option key={level} value={level}>
                    {level === 6 ? "全部展开" : `展开到 H${level}`}
                  </option>
                ))}
              </select>
            )}
            {outlineOpen &&
              (outline.length ? (
                visibleHeadings.map(({ heading, index, hasChildren }) => (
                  <div
                    key={heading.id}
                    className={`outline-h${heading.level}${hasChildren && !collapsed.has(heading.id) ? " outline-item-open" : ""}`}
                  >
                    <div
                      className="outline-row outline-item"
                      data-level={heading.level}
                      style={{ paddingInlineStart: (heading.level - 1) * 12 }}
                    >
                      {hasChildren ? (
                        <button
                          className="outline-toggle outline-expander"
                          aria-expanded={!collapsed.has(heading.id)}
                          aria-label={
                            (collapsed.has(heading.id) ? "展开 " : "收起 ") + heading.title
                          }
                          onClick={() => toggleHeading(heading.id)}
                        />
                      ) : (
                        <span className="outline-toggle" />
                      )}
                      <button
                        className="outline-title outline-label"
                        title={heading.title}
                        onClick={() => jumpToHeading(index)}
                      >
                        {heading.title}
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <p>文档暂无标题</p>
              ))}
          </div>
        </nav>
        {outlineOpen && (
          <div
            className="outline-divider"
            role="separator"
            tabIndex={0}
            aria-label="大纲宽度"
            aria-orientation="vertical"
            aria-controls="document-outline"
            aria-valuemin={minOutlineWidth}
            aria-valuemax={maxOutlineWidth}
            aria-valuenow={outlineWidth}
            aria-valuetext={`${outlineWidth} 像素`}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              dragOffset.current = event.clientX - outlineWidth;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                setPreferredWidth(clampWidth(event.clientX - dragOffset.current));
              }
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              setPreferredWidth(clampWidth(outlineWidth + (event.key === "ArrowRight" ? 16 : -16)));
            }}
          />
        )}
        {editing ? (
          <textarea
            aria-label="Markdown 源文"
            placeholder="写下 Markdown…"
            spellCheck={false}
            readOnly={busy}
            style={{ fontSize: (16 * zoomPercent) / 100 }}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        ) : (
          <Preview
            content={content}
            path={path}
            theme={activeCss}
            scale={zoomPercent / 100}
            onWheel={onWheel}
          />
        )}
      </div>
    </main>
  );
}
