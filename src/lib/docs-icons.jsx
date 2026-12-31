import {
  AppWindow,
  Calendar,
  Cart,
  GraphUp,
  Globe,
  NetworkLeft,
  NetworkRight,
  PhonePlus,
  Phone,
  PhoneIncome,
  RedoCircle,
  Codepen,
  MultiBubble,
  BadgeCheck,
  Book,
  BookStack,
  Brain,
  Building,
  PlugTypeA,
  ChatBubbleEmpty,
  ChatPlusIn,
  Flash,
  Code,
  Copy,
  ChatBubble,
  ChatBubbleCheck,
  ChatBubbleQuestion,
  ChatBubbleTranslate,
  ChatLines,
  MessageText,
  Clock,
  ClockRotateRight,
  CloudSync,
  Coins,
  CodeBrackets,
  CodeBracketsSquare,
  Compass,
  Cpu,
  CreditCard,
  Cube,
  DatabaseSearch,
  DatabaseCheck,
  DatabaseTag,
  DataTransferBoth,
  Dialpad,
  DocMagnifyingGlass,
  Download,
  FastArrowRight,
  Forward,
  GitFork,
  GraduationCap,
  Group,
  Headset,
  HeadsetBolt,
  HeadsetHelp,
  HelpCircle,
  Journal,
  Key,
  Language,
  LightBulb,
  Link,
  ShareAndroid,
  WebWindow,
  Page,
  List,
  Lock,
  Megaphone,
  MicrophoneCheck,
  SendDiagonal,
  MicrophoneSpeaking,
  MusicDoubleNote,
  Network,
  OpenBook,
  PhoneOutcome,
  PhoneXmark,
  PlaySolid,
  Puzzle,
  Rocket,
  RssFeed,
  Server,
  SecurityPass,
  ShieldCheck,
  ClipboardCheck,
  Import,
  Internet,
  AntennaSignal,
  CableTag,
  MagicWand,
  Mail,
  Podcast,
  SineWave,
  SoundHigh,
  Sparks,
  Notes,
  TaskList,
  Telegram,
  Terminal,
  TerminalTag,
  TestTube,
  Timer,
  Translate,
  ViewGrid,
  VoiceXmark,
  UserPlus,
  Voice,
  VoiceScan,
  VoiceSquare,
  WarningTriangle,
  Whatsapp,
  Wrench,
} from "iconoir-react";

// The docs sidebar (section separators + every page in content/docs/) is
// icon-led, Vapi-style. Fumadocs' `loader({ icon })` option calls this
// resolver once per file/folder/separator node in the page tree, passing the
// raw `icon` string from meta.json (`"---[Name]Title---"`) or MDX frontmatter
// (`icon: Name`) — see node_modules/fumadocs-core/dist/icon-*.js. `undefined`
// means the node carries no icon string at all.
//
// This map only imports the ~44 icons actually used, so bundlers tree-shake
// the other ~1600 iconoir-react exports instead of shipping the whole set.
const ICONS = {
  Calendar,
  Cart,
  GraphUp,
  Globe,
  NetworkLeft,
  NetworkRight,
  PhonePlus,
  Phone,
  PhoneIncome,
  RedoCircle,
  Codepen,
  MultiBubble,
  // fumadocs-core's loader builds an invisible top-level "folder" node
  // wrapping the whole content/docs/ tree (the `isGlobalRoot` folder in
  // loader-CoSFINvo.js's `buildFolder`). That node is never rendered — the
  // final `{ type: "root", ... }` object the UI walks doesn't even copy its
  // `icon` over — but it still runs through the SAME `icon` plugin as every
  // real file/folder/separator, so it needs a resolvable name or the
  // fail-closed `undefined` branch below throws on a build that has nothing
  // actually wrong. `content/docs/meta.json`'s top-level `"icon": "Book"`
  // supplies it (matches the nav title icon in docs-layout.config.jsx).
  Book,

  // --- section separators (content/docs/meta.json) ---
  Rocket,
  Clock,
  ClockRotateRight,
  GraduationCap,
  Compass,
  AppWindow,
  Puzzle,
  CodeBrackets,
  LightBulb,
  Cpu,

  // --- Get started ---
  OpenBook,
  FastArrowRight,
  TerminalTag,
  Download,
  Brain,
  PlugTypeA,
  ChatBubbleEmpty,
  ChatPlusIn,
  Flash,
  Code,
  Copy,
  Sparks,
  Key,
  CreditCard,
  Coins,

  // --- Release log ---
  Journal,

  // --- Tutorials ---
  PlaySolid,

  // --- Guides ---
  Building,
  ViewGrid,
  Link,
  ShareAndroid,
  WebWindow,
  Page,
  PhoneOutcome,
  Dialpad,
  Timer,
  ChatLines,
  Translate,
  VoiceXmark,
  PhoneXmark,
  SineWave,
  MusicDoubleNote,
  MicrophoneCheck,
  SendDiagonal,
  MicrophoneSpeaking,
  UserPlus,
  Voice,
  VoiceScan,
  GitFork,
  Notes,
  TaskList,
  TestTube,
  Headset,
  HeadsetBolt,
  HeadsetHelp,
  Mail,
  HelpCircle,
  DocMagnifyingGlass,
  DatabaseSearch,
  DatabaseTag,
  ChatBubble,
  MessageText,
  ChatBubbleCheck,
  ChatBubbleQuestion,
  Telegram,
  Whatsapp,
  Forward,
  ShieldCheck,
  SecurityPass,
  ClipboardCheck,
  Import,
  Internet,
  AntennaSignal,
  CableTag,
  MagicWand,

  // --- Customer applications ---
  DataTransferBoth,
  DatabaseCheck,
  Cube,
  Megaphone,
  Group,
  ChatBubbleTranslate,
  BadgeCheck,

  // --- MCP tools ---
  Server,
  Wrench,
  Lock,

  // --- API reference ---
  Network,
  CodeBracketsSquare,
  Terminal,
  RssFeed,
  WarningTriangle,

  // --- Concepts ---
  CloudSync,
  Language,

  // --- Agent surface ---
  Podcast,
  SoundHigh,
  VoiceSquare,
  List,
  BookStack,
};

/**
 * Fail-closed icon resolver for the docs sidebar page tree.
 *
 * - `undefined` (a page or separator with no `icon` string at all — a missing
 *   frontmatter field, or a zod schema that silently stripped it) THROWS
 *   instead of rendering an iconless row. That failure must surface at build
 *   time, not as a quiet gap in the sidebar noticed only by eye.
 * - An icon name with no entry in `ICONS` THROWS naming it, so a typo in
 *   frontmatter or meta.json fails the build instead of shipping unseen.
 * - A known name renders the icon at the sidebar's standard size. Fumadocs'
 *   own sidebar CSS already constrains descendant `svg` to `size-4` /
 *   `shrink-0` (see fumadocs-ui/dist/layouts/docs/slots/sidebar.js) and the
 *   icon inherits `currentColor`, so it automatically goes muted on an
 *   inactive row and primary-colored on the active one with no extra CSS.
 *   The className/strokeWidth are set explicitly anyway so the icon renders
 *   correctly if ever used outside that sidebar chrome.
 */
export function resolveDocsIcon(name) {
  if (name === undefined) {
    throw new Error("docs sidebar: node without an icon");
  }
  const Icon = ICONS[name];
  if (!Icon) {
    throw new Error(`docs sidebar: unknown icon "${name}"`);
  }
  return <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />;
}

// Exposed for scripts/sidebar-icons.test.mjs: every map entry must be a real
// iconoir-react export, and every icon name used in content/ must resolve
// here.
export const docsIconNames = Object.keys(ICONS);
