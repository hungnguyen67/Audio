import { createElement } from "react";

/**
 * The five glyphs this app draws, with Lucide's geometry copied verbatim (ISC licensed) — the icon
 * library itself never ships. Every glyph is a 24px stroked square that inherits `currentColor`,
 * so `size` and `strokeWidth` behave exactly as they did with the package.
 */
function makeIcon(name, node) {
  const Icon = ({ size = 24, strokeWidth = 2, className, children, ...rest }) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `lucide lucide-${name} ${className}` : `lucide lucide-${name}`}
      {...rest}
    >
      {node.map(([tag, attrs], index) => createElement(tag, { key: index, ...attrs }))}
      {children}
    </svg>
  );
  Icon.displayName = name;
  return Icon;
}

export const FileUp = makeIcon("file-up", [
    ["path", { d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" }],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }],
    ["path", { d: "M12 12v6" }],
    ["path", { d: "m15 15-3-3-3 3" }],
]);

export const Headphones = makeIcon("headphones", [
    ["path", { d: "M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" }],
]);

export const Plus = makeIcon("plus", [
    ["path", { d: "M5 12h14" }],
    ["path", { d: "M12 5v14" }],
]);

export const Trash2 = makeIcon("trash", [
    ["path", { d: "M10 11v6" }],
    ["path", { d: "M14 11v6" }],
    ["path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" }],
    ["path", { d: "M3 6h18" }],
    ["path", { d: "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" }],
]);

export const X = makeIcon("x", [
    ["path", { d: "M18 6 6 18" }],
    ["path", { d: "m6 6 12 12" }],
]);
