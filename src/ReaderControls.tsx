import { useEffect, useRef, type KeyboardEvent } from "react";

const paths = {
  panel:
    "M5 3.75h14A2.25 2.25 0 0 1 21.25 6v12A2.25 2.25 0 0 1 19 20.25H5A2.25 2.25 0 0 1 2.75 18V6A2.25 2.25 0 0 1 5 3.75ZM9 4v16",
  folder:
    "M3 16V6a2 2 0 0 1 2-2h4l2.5 2.75H18a2 2 0 0 1 2 2V10M3 18l2.4-6.75A1.9 1.9 0 0 1 7.2 10h13a1.5 1.5 0 0 1 1.45 1.95L19.3 19A1.6 1.6 0 0 1 18 20H4.5A1.6 1.6 0 0 1 3 18Z",
  save: "M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v6h7V3M7.5 21v-7h9v7",
  edit: "m14.75 5.25 4 4M4 20l4.9-1 11-11a2.85 2.85 0 0 0-4-4l-11 11L4 20Zm9.5 0H21",
  read: "M12 6.2C9 4 5.2 4 2.5 4.9v14C5.8 18 9 18 12 20c3-2 6.2-2 9.5-1.1v-14C18.8 4 15 4 12 6.2ZM12 6.2V20",
  palette:
    "M12 2.5a9.5 9.5 0 1 0 0 19c1.8 0 2.8-1.6 1.75-3.4-1.2-2.1-.3-3.7 2-3.7h2c2.4 0 3.75-1.6 3.75-4 0-4.6-4.5-7.9-9.5-7.9ZM6.5 12h.35M9 7.9h.35M14 6.8h.35M17.5 10h.35",
  layers: "m3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5",
  down: "m6 9 6 6 6-6",
  check: "m4 12 5 5 11-11",
  upload: "M12 15V3m-5 5 5-5 5 5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  document: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M8 13h8m-8 4h5",
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Flower() {
  return (
    <svg className="flower" aria-hidden="true" viewBox="0 0 40 40" width="36" height="36">
      <defs>
        <linearGradient id="petal" x1="0" y1="0" x2=".85" y2="1">
          <stop stopColor="#a6b4ff" />
          <stop offset=".5" stopColor="#7587eb" />
          <stop offset="1" stopColor="#485ac1" />
        </linearGradient>
      </defs>
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <path
          key={angle}
          fill="url(#petal)"
          transform={`rotate(${angle} 20 20)`}
          d="M19 17.2C14 14.3 11.7 8.3 14.8 4a6.1 6.1 0 0 1 10.1.3C27 8 24.3 13.6 19 17.2Z"
        />
      ))}
    </svg>
  );
}

function useReaderPopover() {
  const popover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Clicks in the preview iframe don't reach the parent document's light-dismiss handler.
    const dismiss = () => popover.current?.hidePopover?.();
    window.addEventListener("blur", dismiss);
    return () => window.removeEventListener("blur", dismiss);
  }, []);
  return popover;
}

export function OutlineLevels({ onExpand }: { onExpand: (level: number) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useReaderPopover();

  function navigate(event: KeyboardEvent) {
    const menu = popover.current;
    if (!menu || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!menu.matches(":popover-open")) trigger.current?.click();
    const items = Array.from(menu.querySelectorAll("button"));
    const current = items.findIndex((button) => button === document.activeElement);
    const last = items.length - 1;
    const target = {
      Home: 0,
      End: last,
      ArrowDown: current === last ? 0 : current + 1,
      ArrowUp: current <= 0 ? last : current - 1,
    }[event.key];
    items[target ?? 0].focus();
  }

  return (
    <>
      <button
        className="level-key"
        ref={trigger}
        title="按标题等级展开"
        aria-label="按标题等级展开"
        popoverTarget="outline-levels"
        onKeyDown={navigate}
      >
        <Icon name="layers" size={16} />
        <Icon name="down" size={12} />
      </button>
      <div
        id="outline-levels"
        className="reader-popover"
        ref={popover}
        popover="auto"
        role="group"
        aria-label="按等级展开"
        onKeyDown={navigate}
        onBeforeToggle={(event) => {
          if (event.newState !== "open" || !trigger.current) return;
          const { right, bottom } = trigger.current.getBoundingClientRect();
          event.currentTarget.style.setProperty("--level-right", `${right}px`);
          event.currentTarget.style.setProperty("--level-top", `${bottom + 8}px`);
        }}
      >
        <strong>按等级展开</strong>
        {[1, 2, 3, 4, 5, 6].map((level) => (
          <button
            key={level}
            onClick={() => {
              popover.current?.hidePopover();
              onExpand(level);
            }}
          >
            {level === 6 ? "全部展开" : `展开到 H${level}`}
          </button>
        ))}
      </div>
    </>
  );
}

export function ThemePicker({
  selected,
  custom,
  busy,
  select,
  onImport,
}: {
  selected: string;
  custom: boolean;
  busy: boolean;
  select: (name: string) => void;
  onImport: () => void;
}) {
  const popover = useReaderPopover();
  const options = [
    ["default", "默认主题"],
    ["newsprint", "Newsprint"],
  ];
  if (custom) options.push(["custom", "自定义主题"]);
  return (
    <>
      <button
        className="keycap theme-key"
        popoverTarget="reader-themes"
        title="预览主题"
        aria-label="预览主题"
      >
        <Icon name="palette" size={20} />
      </button>
      <div
        popover="auto"
        id="reader-themes"
        className="reader-popover"
        role="group"
        aria-label="预览主题"
        ref={popover}
      >
        <strong>预览主题</strong>
        {options.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={selected === key}
            onClick={() => {
              select(key);
              popover.current?.hidePopover();
            }}
          >
            <span aria-hidden="true" className={`swatch ${key}`}>
              Aa
            </span>
            {label}
            {key === selected && <Icon name="check" size={16} />}
          </button>
        ))}
        <hr />
        <button
          disabled={busy}
          onClick={() => {
            popover.current?.hidePopover();
            onImport();
          }}
        >
          <Icon name="upload" size={16} /> 导入 CSS 主题
        </button>
      </div>
    </>
  );
}
