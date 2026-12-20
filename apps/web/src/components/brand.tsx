/** The Plugsy mascot: a speech bubble with two plug pins. It looks unsure when the bot is. */
export function Mascot({ size, unsure = false }: { size: number; unsure?: boolean }) {
  return (
    <svg className="mascot" aria-hidden="true" width={size} height={size} viewBox="0 0 100 100">
      <g stroke="#161616" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
        <rect x="28" y="4" width="11" height="26" rx="3" fill="#ff5a36" />
        <rect x="61" y="4" width="11" height="26" rx="3" fill="#ff5a36" />
        <path
          fill="#e3f2cc"
          d="M24 26h52a14 14 0 0 1 14 14v30a14 14 0 0 1-14 14H50L33 97V84h-9a14 14 0 0 1-14-14V40a14 14 0 0 1 14-14z"
        />
        <path fill="none" d={unsure ? 'M40 69h20' : 'M38 66c4 5 20 5 24 0'} />
      </g>
      <circle cx="37" cy="51" r="5.5" fill="#161616" />
      <circle cx="63" cy="51" r="5.5" fill="#161616" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <Mascot size={36} />
      Plugsy
    </span>
  );
}

const ICONS = {
  home: 'M4 11l8-7 8 7v9H4z',
  files: 'M6 3h8l4 4v14H6zM14 3v4h4',
  ask: 'M4 5h16v11H11l-5 4v-4H4z',
  inbox: 'M4 5h16v14H4zM4 13h5l1 2h4l1-2h5',
  website: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16',
};
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}
