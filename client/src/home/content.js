// All the words, numbers and colours of the home page in one place (client/test/home checks them).
// Layout, sizes and motion follow the OBLO template (measured from it); every word, number and shape
// here is Boardly's own, and everything stated is true of the app.

export const COLORS = {
  blue: "#205CFA",
  navy: "#0F379E",
  ink: "#101A5C",
  coral: "#F37B79",
  coral3d: "#FC6A4B",
  yellow: "#F8E852",
  pink: "#F25AA8",
  purple: "#8A2B90",
  cream: "#F5EEE4",
  white: "#F4F7FE",
};

// The seven blocks, top to bottom. `theme` decides the navbar colours while a block is on screen.
export const SECTIONS = [
  { id: "hero", theme: "blue" },
  { id: "manifesto", theme: "blue" },
  { id: "services", theme: "coral" },
  { id: "work", theme: "cream" },
  { id: "process", theme: "navy" },
  { id: "clients", theme: "blue" },
  { id: "contact", theme: "yellow" },
];
export const DARK_TEXT_THEMES = ["coral", "cream", "yellow"]; // blocks where the navbar text is dark

export const NAV = [
  { label: "Work", href: "#work", go: "work" },
  { label: "Studio", href: "#process", go: "process" },
  { label: "Features", href: "#services", go: "services" },
  { label: "Start", href: "#contact", go: "contact" },
];

export const HERO = {
  eyebrow: "Real-time whiteboard",
  title: ["Boards", "You can", "Touch"],
  copy: ["We make drawing together feel physical,", "for a more tangible tomorrow."],
  cta: "Try a board",
};

export const MANIFESTO = {
  kicker: "Manifesto",
  // [text, shape] pieces: a shape after the text pops in while you read
  parts: [
    ["Every great idea starts as a", "c"],
    ["simple shape. We give it", "h"],
    ["space, colour", "t"],
    ["and people to build it with.", null],
  ],
  foot: ["Shape", "Idea", "Together"],
};

export const SERVICES = {
  kicker: "Features",
  title: "What we make possible",
  items: [
    {
      id: "draw",
      title: "Draw",
      text: "Pen, shapes and text, live on every screen.",
      list: ["Pen and shapes", "Text and arrows", "Live cursors"],
    },
    {
      id: "notes",
      title: "Notes",
      text: "Sticky notes you can type on, move and group.",
      list: ["Seven colours", "Edit in place", "Drag to group"],
    },
    {
      id: "share",
      title: "Share",
      text: "Invite with a code. Owners edit, viewers watch.",
      list: ["Invite codes", "Owner, editor, viewer", "See who is here"],
    },
    {
      id: "safe",
      title: "Safe",
      text: "Undo that only touches your own work.",
      list: ["Personal undo", "Saves as you go", "Export to PNG"],
    },
  ],
};

export const WORK = {
  kicker: "Use cases",
  title: ["Selected", "Cases"],
  cases: [
    {
      id: "teams",
      tag: "Brainstorm",
      title: ["Team", "Jam"],
      bg: "#FC7A5A",
      fg: "#101A5C",
      art: "notes",
      body: "Drop sticky notes, sketch arrows between them and move ideas around while everyone watches it happen live.",
      stats: [
        ["20", "People tested live"],
        ["7", "Note colours"],
        ["3", "Roles"],
      ],
    },
    {
      id: "classes",
      tag: "Teach",
      title: ["Class", "Room"],
      bg: "#8A2B90",
      fg: "#ffffff",
      art: "shapes",
      body: "Draw the lesson as you talk. Students watch as viewers, or join in as editors when it is their turn.",
      stats: [
        ["10", "Tools"],
        ["1", "Code to join"],
        ["PNG", "Export"],
      ],
    },
    {
      id: "projects",
      tag: "Plan",
      title: ["Project", "Plans"],
      bg: "#2A55F0",
      fg: "#ffffff",
      art: "board",
      body: "Map the work in columns, move cards as things change, and keep every version safe while you do.",
      stats: [
        ["∞", "Space to grow"],
        ["Auto", "Saving"],
        ["Undo", "Per person"],
      ],
    },
    {
      id: "workshops",
      tag: "Present",
      title: ["Pitch", "Day"],
      bg: "#F5EEE4",
      fg: "#14206B",
      art: "chart",
      body: "One endless canvas that follows your story instead of slides: zoom in on the detail, pan to the next idea.",
      stats: [
        ["Zoom", "In and out"],
        ["Pan", "Anywhere"],
        ["Dark", "Or light"],
      ],
    },
  ],
};

export const PROCESS = {
  kicker: "Studio process",
  title: ["From sketch to", "something you", "can touch"],
  steps: [
    {
      n: "01",
      name: "Sketch",
      text: "We open a blank board and find the one shape the idea can own. In lines, in minutes.",
    },
    {
      n: "02",
      name: "Sculpt",
      text: "We give it mass. Move notes, group them, invite your people with a short code.",
    },
    {
      n: "03",
      name: "Ship",
      text: "We add colour and character, then export it and keep every change safe.",
    },
  ],
};

export const MARQUEE = {
  solid: ["Draw", "Notes", "Share", "Undo"],
  hollow: "Boards you can touch",
};

export const CLIENTS = {
  kicker: "Built for",
  title: "Built for",
  copy: "Small teams, classrooms and clubs who think better together on one shared canvas.",
  stats: [
    { count: 20, plus: true, label: "people tested on one board" },
    { count: 15, label: "acceptance tests passing" },
    { count: 4, label: "builders behind it" },
  ],
  tiles: [
    { name: "Teams", icon: "wave" },
    { name: "Classes", icon: "diamond" },
    { name: "Studios", icon: "arch" },
    { name: "Clubs", icon: "hexagon" },
    { name: "Workshops", icon: "star" },
    { name: "Friends", icon: "dots" },
  ],
};

export const RECOGNITION = {
  kicker: "Built & tested",
  rows: [
    { year: "2026", name: "Live sync", project: "Strokes appear for everyone", shape: "c" },
    { year: "2026", name: "Safe saving", project: "Survives dropped connections", shape: "t" },
    { year: "2026", name: "Personal undo", project: "Only touches your work", shape: "h" },
    { year: "2026", name: "PNG export", project: "Take the board with you", shape: "s" },
  ],
};

export const CONTACT = {
  kicker: "Start",
  title: ["Let's make", "something", "you can touch"],
  modes: [
    { id: "join", label: "Join a board", action: "Join board" },
    { id: "create", label: "New account", action: "Create account" },
    { id: "login", label: "Log in", action: "Log in" },
  ],
  note: ["Drag the sculpture. Poke the shapes.", "Then start a board."],
  lines: [
    ["Project", "Boardly, a student project"],
    ["Built with", "React, Node, MongoDB"],
  ],
  copy: "Copy site address",
};

export const FOOTER = {
  links: [
    { label: "Home", href: "#hero", go: "hero" },
    { label: "Projects", href: "#work", go: "work" },
    { label: "Clients", href: "#clients", go: "clients" },
    { label: "Studio", href: "#process", go: "process" },
    { label: "Start", href: "#contact", go: "contact" },
  ],
  copyright: "© 2026 Boardly. Shapes with feelings.",
};

// Pairs of (text, background) that must stay readable. Large = 24px+ (or 19px bold+): 3:1, else 4.5:1.
export const CONTRAST_PAIRS = [
  { name: "white on blue", text: "#FFFFFF", bg: COLORS.blue },
  { name: "white headline on coral", text: "#FFFFFF", bg: "#F26A4E", large: true },
  { name: "ink on coral", text: COLORS.ink, bg: "#F26A4E" },
  { name: "ink on cream", text: COLORS.ink, bg: COLORS.cream },
  { name: "ink on yellow", text: COLORS.ink, bg: COLORS.yellow },
  { name: "white on ink footer", text: "#FFFFFF", bg: COLORS.ink },
  { name: "yellow on ink", text: COLORS.yellow, bg: COLORS.ink },
  { name: "blue-navy on yellow button", text: "#0e32a1", bg: COLORS.yellow },
  { name: "white on purple", text: "#FFFFFF", bg: COLORS.purple },
  { name: "ink on coral card", text: COLORS.ink, bg: "#FC7A5A" },
  { name: "white on card blue", text: "#FFFFFF", bg: "#2A55F0" },
  { name: "ink on cream card", text: "#14206B", bg: COLORS.cream },
  { name: "yellow on navy steps", text: COLORS.yellow, bg: COLORS.navy },
  { name: "white on navy", text: "#FFFFFF", bg: COLORS.navy },
];
