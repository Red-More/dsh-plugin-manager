/**
 * The plugin's stylesheet.
 *
 * Every rule is scoped under the `.dsm-` prefix and uses only host theme tokens,
 * so the panel inherits light and dark presentation instead of hard-coding
 * colors. `--dsm-control-h` is the single control height shared by the top
 * segmented control, the workspace select, the header buttons and the row split
 * buttons; nothing along a bar can drift a pixel off its neighbours.
 *
 * @module dsh-plugin-manager/client/styles
 */

/** The stylesheet text. */
export const CSS = `
.dsm-view{
  /* One control height for the top bar, and one smaller height for the controls
     that live inside a card row (about 0.75 of it). */
  --dsm-control-h:32px;
  --dsm-tool-h:24px;
  --dsm-tool-radius:6px;
  /* One stroke rule for every surface, so nothing melts into the background.
     l2 is the first token that stays visible on both light and dark themes. */
  --dsm-stroke:var(--dsw-alias-border-l2);
  --dsm-stroke-strong:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));
  /* The page sits one step below the card surface so cards float above it in
     both themes: bg-base is white in light mode (nothing is brighter), so the
     page is a token-mixed step darker and the card uses the raised layer. */
  --dsm-page-bg:var(--dsw-alias-bg-base);
  --dsm-page-bg:color-mix(in srgb,var(--dsw-alias-bg-base) 90%,var(--dsw-static-neutral-1000,#000));
  height:100%;min-height:0;display:flex;overflow:hidden;
  color:var(--dsw-alias-label-primary);background:var(--dsm-page-bg);
  font-family:var(--dsw-font-family);font-size:13px;line-height:1.45}
.dsm-root{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.dsm-spacer{flex:1;min-width:0}

/* top bar */
.dsm-topbar{flex:none;display:flex;align-items:center;gap:12px;padding:10px 22px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsm-segments{flex:none;display:inline-flex;align-items:stretch;height:var(--dsm-control-h);padding:2px;gap:2px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);border:1px solid var(--dsw-alias-border-l1);box-sizing:border-box}
.dsm-segItem{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;line-height:1;padding:0 12px;border-radius:6px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;box-sizing:border-box}
.dsm-segItem:hover{color:var(--dsw-alias-label-primary)}
.dsm-segItem[data-active="true"]{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);font-weight:600}
.dsm-segItem[data-active="true"]:hover{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}
.dsm-select{font:inherit;font-size:12px;color:var(--dsw-alias-label-primary);background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;height:var(--dsm-control-h);padding:0 8px;max-width:240px;outline:none;cursor:pointer;box-sizing:border-box}
.dsm-select:focus{border-color:var(--dsw-alias-label-secondary)}

/* body and header */
.dsm-body{flex:1;min-height:0;display:flex;overflow:hidden}
.dsm-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:16px;padding:14px 22px 18px;overflow:hidden}
.dsm-titleRow{flex:none;display:flex;align-items:center;gap:12px}
.dsm-title{margin:0;font-size:22px;font-weight:700;line-height:28px;letter-spacing:-.01em}
.dsm-titleGroup{flex:none;display:flex;align-items:center;gap:8px;min-width:0}
.dsm-actions{flex:none;display:flex;align-items:center;gap:8px}
.dsm-stats{margin:0;font-size:12.5px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}

/* buttons */
.dsm-btn{appearance:none;display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:13px;height:var(--dsm-control-h);padding:0 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap;box-sizing:border-box}
.dsm-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-btn:disabled{opacity:.5;cursor:default}
.dsm-btnPrimary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
.dsm-btnPrimary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.dsm-btnDanger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
/* A text-level action, for "do not show again" beside a primary button. */
.dsm-linkBtn{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;padding:2px 4px;border-radius:4px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.dsm-linkBtn:hover{color:var(--dsw-alias-label-primary)}
.dsm-iconBtn{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border-radius:6px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.dsm-iconBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-iconBtn:disabled{opacity:.45;cursor:default}
.dsm-infoTip{position:relative;display:inline-flex;align-items:center}
.dsm-infoTipTrigger{flex:none}
.dsm-infoTip[data-tone="warn"] .dsm-infoTipTrigger{color:var(--dsw-alias-state-warn-primary)}
.dsm-infoTip[data-tone="error"] .dsm-infoTipTrigger{color:var(--dsw-alias-state-error-primary)}
/* The card is fixed so the scrolling list and the workspace's overflow cannot
   clip it; its coordinates are measured from the trigger when it opens. */
.dsm-infoTipPanel{position:fixed;z-index:900;width:min(380px,calc(100vw - 16px));max-height:min(70vh,520px);overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:10px;border:1px solid var(--dsm-stroke-strong);background:var(--dsw-alias-bg-base);box-shadow:var(--dsw-alias-shadow-lv2,0 10px 30px var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.65;box-sizing:border-box;text-align:left}
/* Card-row icon button: same height, radius and stroke as the split control so
   the two read as one control group. */
.dsm-toolBtn{appearance:none;flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--dsm-tool-h);height:var(--dsm-tool-h);padding:0;border-radius:var(--dsm-tool-radius);border:1px solid var(--dsm-stroke);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:10px;line-height:1;cursor:pointer;box-sizing:border-box}
.dsm-toolBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-toolBtn:disabled{opacity:.5;cursor:default}
.dsm-toolBtn[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-spinner{width:10px;height:10px;flex:none;border-radius:50%;border:1.5px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-label-secondary);animation:dsm-spin .8s linear infinite}
@keyframes dsm-spin{to{transform:rotate(360deg)}}

/* search and filters */
.dsm-searchWrap{position:relative;display:flex;align-items:center;flex:none;width:100%}
.dsm-search{width:100%;font:inherit;font-size:13.5px;padding:9px 30px 9px 34px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);outline:none}
.dsm-search::placeholder{color:var(--dsw-alias-label-tertiary)}
.dsm-search:focus{border-color:var(--dsw-alias-label-tertiary)}
.dsm-searchIcon{position:absolute;left:11px;display:flex;color:var(--dsw-alias-label-tertiary);pointer-events:none}
.dsm-searchClear{position:absolute;right:7px;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:13px;line-height:1}
.dsm-searchClear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-filterRow{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsm-chipGroup{display:flex;align-items:center;gap:6px}
.dsm-chip{appearance:none;font:inherit;font-size:12.5px;padding:5px 13px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}
.dsm-chip:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-chip[data-active="true"]{border-color:var(--dsw-alias-label-secondary);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);font-weight:600}
.dsm-countLabel{font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}

/* banners and empty states */
.dsm-banner{flex:none;display:flex;align-items:flex-start;gap:8px;padding:7px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsm-banner[data-tone="warn"]{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.dsm-banner[data-tone="error"]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dsm-banner[data-tone="ok"]{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.dsm-bannerActions{margin-left:auto;display:flex;gap:4px;flex:none;align-items:center}
.dsm-empty{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:32px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:12.5px}
.dsm-emptyPanel{margin-top:8px}
.dsm-emptyTitle{color:var(--dsw-alias-label-secondary);font-size:13.5px;font-weight:600}
.dsm-emptyHint{max-width:520px;font-size:11.5px;line-height:1.6}

/* list and groups */
.dsm-list{flex:1;min-height:0;display:flex;flex-direction:column;gap:14px;overflow-y:auto;overflow-x:hidden;padding-right:2px}
.dsm-group{display:flex;flex-direction:column;gap:8px}
.dsm-groupHead{display:flex;align-items:center;gap:6px;width:100%;padding:2px 2px 0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:600;cursor:pointer;text-align:left}
.dsm-groupHead:hover{color:var(--dsw-alias-label-primary)}
.dsm-caret{flex:none;width:4px;height:4px;border-bottom:1.4px solid currentColor;border-right:1.4px solid currentColor;transform:rotate(-45deg);transition:transform .14s}
.dsm-groupHead[aria-expanded="true"] .dsm-caret{transform:rotate(45deg)}
.dsm-groupTitle{flex:none;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-groupCount{flex:none;font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dsm-groupRule{flex:1;height:1px;background:var(--dsw-alias-border-l1)}

/* card grid: fixed geometry, hover changes paint only */
.dsm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;align-items:stretch}
.dsm-cardWrap{display:flex;flex-direction:column;gap:6px;min-width:0;height:100%}
.dsm-card{position:relative;display:flex;flex-direction:column;align-items:stretch;height:100%;gap:12px;padding:10px 16px 6px;border-radius:10px;border:1px solid var(--dsm-stroke);background:var(--dsw-alias-bg-base);cursor:default;transition:border-color .12s}
.dsm-card:hover{border-color:var(--dsm-stroke-strong)}
.dsm-card[data-shadowed="true"]{opacity:.6}
.dsm-card[data-enabled="true"] .dsm-tile{color:var(--dsw-alias-state-success-primary)}
.dsm-cardHead{display:flex;align-items:center;gap:10px;min-width:0}
/* The mark is a label on the row, not a picture: the chip and its glyph are
   kept small so the name wins the first glance. */
.dsm-tile{flex:none;display:flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:4px;border:1px solid var(--dsm-stroke);color:var(--dsw-alias-label-secondary);background:transparent}
.dsm-name{flex:1;min-width:0;font-weight:600;font-size:13px;line-height:18px;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-tags{flex:none;display:flex;align-items:center;gap:4px;min-width:0;flex-wrap:nowrap}
.dsm-tag{flex:none;font-size:10.5px;line-height:16px;padding:0 7px;border-radius:999px;border:1px solid var(--dsm-stroke);color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.dsm-tag[data-tone="ok"]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.dsm-tag[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.dsm-tag[data-tone="muted"]{color:var(--dsw-alias-label-tertiary)}

/* The description owns a full row and may run to two lines: one line cut the
   sentence to a fragment at card width, and the name already carries identity. */
.dsm-desc{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;min-width:0;font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;overflow-wrap:anywhere}
/* One action bar at the bottom of every card. The reason note shares it with the
   controls and gives up width first (ellipsis, with the sentence in the title),
   so the split control and the more trigger never move to a row of their own. */
.dsm-cardFoot{display:flex;align-items:center;gap:8px;min-width:0;min-height:var(--dsm-tool-h);margin-top:auto}
.dsm-cardNote{flex:0 1 auto;min-width:0;max-width:100%;padding:2px 9px;border:1px solid var(--dsm-stroke);border-radius:999px;background:transparent;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* The state pill keeps its own width too; the note beside it is what gives up
   text when the row runs out of room. */
.dsm-statusPill{flex:none;display:inline-block;position:relative;height:20px;padding:0 9px 0 19px;border-radius:999px;border:1px solid var(--dsm-stroke);background:transparent;font-size:10.5px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box}
.dsm-statusPill::before{content:"";position:absolute;left:8px;top:50%;width:4px;height:4px;margin-top:-2px;border-radius:50%;background:currentColor;opacity:.55}
.dsm-statusPill[data-on="true"]{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.dsm-statusPill[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.dsm-statusPill[data-on="true"]::before{opacity:1}
.dsm-statusPill[data-scoped="true"]{background:var(--dsw-alias-interactive-bg-hover)}
/* Invocation capsule: names what the model and /name actually get. */
/* The capsule is a state label, so it keeps its text; the note beside it is the
   one that gives way when the bar is narrow. */
.dsm-callChip{flex:none;padding:0 7px;border-radius:999px;border:1px solid var(--dsm-stroke);background:transparent;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;box-sizing:border-box}
.dsm-callChip[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}

/* ---- Skill card: state layering, readability and press/selection feedback ---
   Scoped to .dsm-skillCard so the agent, rule and MCP cards keep their own
   tone. An enabled card carries the status colour across background, border,
   tile, title and pill, plus two non-colour signals: the filled tile and the
   left accent edge (and the state label keeps its own words). A disabled card
   drops its fill to the page background and greys out its icon, title and
   description, so the active rows clearly win the first glance. */
.dsm-skillCard{
  /* Disabled / neutral state: a readable grey that still drives the selection
     ring. The enabled and warning states override it below. */
  --dsm-state:var(--dsw-alias-label-secondary);
  --dsm-card-surface:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));
  --dsm-card-border:var(--dsw-alias-border-l4,var(--dsw-alias-border-l3,var(--dsm-stroke-strong)));
  --dsm-pressed-bg:color-mix(in srgb,var(--dsm-card-surface) 82%,var(--dsw-static-neutral-1000,#000));
  background:var(--dsm-page-bg,var(--dsw-alias-bg-base));
  border-color:var(--dsm-card-border);
  cursor:pointer;
  /* Transform, paint and shadow only: no property here can reflow the grid. */
  transition:transform 150ms ease-out,background-color 140ms ease-out,border-color 140ms ease-out,box-shadow 140ms ease-out}
.dsm-skillCard:focus-visible{outline:2px solid var(--dsm-state);outline-offset:2px}
/* The left accent edge: present on active cards, absent on disabled ones. */
.dsm-skillCard::before{content:"";position:absolute;left:0;top:9px;bottom:9px;width:3px;border-radius:0 3px 3px 0;background:var(--dsm-state);opacity:0;pointer-events:none;transition:opacity 140ms ease-out}
.dsm-skillCard[data-enabled="true"]{
  --dsm-state:var(--dsw-alias-state-success-primary);
  background:color-mix(in srgb,var(--dsm-state) 7%,var(--dsm-card-surface));
  border-color:color-mix(in srgb,var(--dsm-state) 70%,var(--dsw-alias-label-primary))}
.dsm-skillCard[data-tone="warn"]{
  --dsm-state:var(--dsw-alias-state-warn-primary);
  background:color-mix(in srgb,var(--dsm-state) 6%,var(--dsm-page-bg,var(--dsw-alias-bg-base)));
  border-color:color-mix(in srgb,var(--dsm-state) 62%,var(--dsw-alias-label-primary))}
.dsm-skillCard[data-enabled="true"]::before,.dsm-skillCard[data-tone="warn"]::before{opacity:1}
/* Hover strengthens the stroke instead of lightening the fill, so a disabled
   card never starts to look active when the pointer crosses it. */
.dsm-skillCard:hover{border-color:color-mix(in srgb,var(--dsm-state) 55%,var(--dsw-alias-label-secondary))}
.dsm-skillCard[data-enabled="true"]:hover,.dsm-skillCard[data-tone="warn"]:hover{border-color:color-mix(in srgb,var(--dsm-state) 84%,var(--dsw-alias-label-primary))}
/* Tile: solid state fill on an active card, greyscale outline on a disabled one. */
.dsm-skillCard .dsm-tile{transition:background-color 140ms ease-out,color 140ms ease-out,border-color 140ms ease-out}
.dsm-skillCard[data-enabled="true"] .dsm-tile,.dsm-skillCard[data-tone="warn"] .dsm-tile{background:var(--dsm-state);border-color:var(--dsm-state);color:var(--dsw-alias-label-on-color,var(--dsw-alias-label-primary-foreground,#fff))}
.dsm-skillCard[data-state="disabled"] .dsm-tile{background:transparent;border-color:var(--dsm-card-border);color:var(--dsw-alias-label-tertiary);filter:grayscale(1);opacity:.7}
/* Text: descriptions move one step brighter; enabled titles carry the state
   hue mixed with the primary label so contrast stays comfortable, while a
   disabled title and description step down instead. */
.dsm-skillCard .dsm-desc{color:var(--dsw-alias-label-secondary)}
.dsm-skillCard[data-enabled="true"] .dsm-name{color:color-mix(in srgb,var(--dsm-state) 46%,var(--dsw-alias-label-primary))}
.dsm-skillCard[data-tone="warn"] .dsm-name{color:color-mix(in srgb,var(--dsm-state) 42%,var(--dsw-alias-label-primary))}
.dsm-skillCard[data-state="disabled"] .dsm-name{color:var(--dsw-alias-label-secondary)}
.dsm-skillCard[data-state="disabled"] .dsm-desc{color:var(--dsw-alias-label-tertiary)}
/* The status pill follows the card: state-coloured with a tinted fill when
   active, neutral grey with the raised border when disabled. */
.dsm-skillCard .dsm-statusPill{border-color:var(--dsm-card-border);color:var(--dsw-alias-label-secondary)}
.dsm-skillCard[data-enabled="true"] .dsm-statusPill[data-on="true"],.dsm-skillCard[data-tone="warn"] .dsm-statusPill[data-tone="warn"]{color:color-mix(in srgb,var(--dsm-state) 58%,var(--dsw-alias-label-primary));border-color:var(--dsm-state);background:color-mix(in srgb,var(--dsm-state) 14%,transparent)}
/* Press: the card shrinks and darkens instantly; releasing lets the base
   transition carry it back (150ms ease-out rebound). */
/* Selected: the ring arrives after the rebound has finished, and the base
   transition makes an old ring fade out without waiting when selection moves. */
.dsm-card.dsm-skillCard[data-open="true"]{border-color:var(--dsm-state);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsm-state) 40%,transparent);transition:transform 150ms ease-out,background-color 140ms ease-out,border-color 140ms ease-out,box-shadow 150ms ease-out 150ms}
.dsm-card.dsm-skillCard[data-pressed="true"]{transform:scale(.975);background-color:var(--dsm-pressed-bg);transition-duration:0ms;transition-delay:0ms}

/* split button: fixed width, so a long pill or note can never squeeze it */
.dsm-split{flex:none;display:inline-flex;align-items:stretch;height:var(--dsm-tool-h);border:1px solid var(--dsm-stroke);border-radius:var(--dsm-tool-radius);overflow:hidden;box-sizing:border-box;background:var(--dsw-alias-bg-base)}
.dsm-splitMain{appearance:none;font:inherit;font-size:11px;line-height:1;padding:0 9px;border:0;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:100%}
.dsm-splitMain:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-splitMain:disabled{opacity:.55;cursor:default}
.dsm-splitCaret{appearance:none;font:inherit;width:18px;padding:0;border:0;border-left:1px solid var(--dsm-stroke);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;height:100%;box-sizing:border-box}
.dsm-splitCaret:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-splitCaret:disabled{opacity:.55;cursor:default}
.dsm-caretGlyph{width:5px;height:5px;border-right:1px solid currentColor;border-bottom:1px solid currentColor;transform:translateY(-1px) rotate(45deg)}

/* menus */
/* Rendered at the document root through a portal, so a card can never clip or
   cover it. The fixed positioning is set inline by the component. */
.dsm-menu{position:fixed;z-index:900;min-width:172px;display:flex;flex-direction:column;gap:2px;padding:5px;border-radius:10px;border:1px solid var(--dsm-stroke);background:var(--dsw-alias-bg-base);box-shadow:var(--dsw-alias-shadow-lv2,0 10px 30px var(--dsw-alias-border-l2));box-sizing:border-box}
.dsm-menuItem{appearance:none;display:block;width:100%;text-align:left;font:inherit;font-size:12px;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;box-sizing:border-box}
.dsm-menuItem:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsm-menuItem:disabled{color:var(--dsw-alias-label-tertiary);opacity:.6;cursor:default}
.dsm-menuItem[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover);font-weight:600}
.dsm-menuItem[data-danger="true"]{color:var(--dsw-alias-state-error-primary)}

/* dialogs */
.dsm-backdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1,var(--dsw-alias-border-l2))}
.dsm-backdropTop{z-index:1010}
.dsm-dialog{width:min(640px,100%);max-height:min(86vh,780px);display:flex;flex-direction:column;overflow:hidden;border-radius:12px;border:1px solid var(--dsm-stroke);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-alias-shadow-lv2,0 18px 48px var(--dsw-alias-border-l2))}
.dsm-dialogHead{flex:none;display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsm-dialogTitle{flex:1;min-width:0;margin:0;font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-dialogBody{flex:1;min-height:0;display:flex;flex-direction:column;gap:12px;padding:14px;overflow-y:auto}
.dsm-dialogFoot{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 14px;border-top:1px solid var(--dsw-alias-border-l1)}
/* The workspace-disable notice: informational, dismissed by any click. */
.dsm-noticeBody{display:flex;flex-direction:column;gap:8px}
.dsm-noticeLine{margin:0;font-size:12.5px;line-height:1.7;color:var(--dsw-alias-label-secondary)}

/* form controls */
.dsm-field{display:flex;flex-direction:column;gap:5px}
.dsm-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsm-promptHead{display:flex;align-items:center;gap:8px}
.dsm-promptArea{min-height:140px}
.dsm-settingsSection{display:flex;flex-direction:column;gap:8px;padding-bottom:12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsm-settingsSection:last-of-type{border-bottom:0;padding-bottom:0}
.dsm-settingsTitle{margin:0;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsm-noteList{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
/* One cleanup category with its inline confirmation. */
.dsm-cleanItem{display:flex;flex-direction:column;gap:6px;padding:8px 0;border-bottom:1px dashed var(--dsw-alias-border-l1)}
.dsm-cleanItem:last-of-type{border-bottom:0}
.dsm-cleanHead{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsm-cleanLabel{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-cleanConfirm{display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover)}
.dsm-cleanPaths{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px;max-height:96px;overflow-y:auto;font-size:11px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
/* Retained configurations: one row per removed workspace, path first. */
.dsm-retiredList{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.dsm-retiredRow{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover)}
.dsm-retiredPath{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-retiredMeta{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsm-retiredNames{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-input,.dsm-textarea{font:inherit;font-size:13px;padding:7px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);outline:none;box-sizing:border-box;width:100%}
.dsm-input:focus,.dsm-textarea:focus{border-color:var(--dsw-alias-label-secondary)}
.dsm-days{width:64px;flex:none}
.dsm-textarea{min-height:120px;resize:vertical;font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:12px;line-height:1.6}
.dsm-hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsm-hintError{font-size:11px;color:var(--dsw-alias-state-error-primary)}
.dsm-inputRow{display:flex;gap:8px;align-items:center}
.dsm-inputRow .dsm-input{flex:1;min-width:0}
/* A path field: the input keeps focus and typing, the button commits the pick.
   Both carry the same height so the row never looks like two controls stacked. */
.dsm-pathRow{display:flex;gap:8px;align-items:stretch}
.dsm-pathRow .dsm-input{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-pathRow .dsm-btn{flex:none}
/* A file input triggered by its own button: the native control keeps its own
   width and styling, so it is hidden rather than restyled. */
.dsm-hiddenFile{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
/* The detected-skill list: one row per bundle the source turned out to hold. */
.dsm-detectList{display:flex;flex-direction:column;gap:6px;max-height:220px;overflow-y:auto;padding:2px}
.dsm-detectRow{display:flex;flex-direction:column;gap:3px;padding:6px 8px;border:1px solid var(--dsm-stroke);border-radius:8px;cursor:pointer}
.dsm-detectRowMain{display:flex;align-items:center;gap:8px;min-width:0}
.dsm-detectRow:hover{border-color:var(--dsm-stroke-strong)}
/* An unticked row is dimmed rather than hidden: the skill still exists, it is
   just not part of this install. */
.dsm-detectRow[data-checked="true"]{background:var(--dsw-alias-bg-base)}
.dsm-detectRow:not([data-checked="true"]){opacity:.55}
.dsm-detectRow .dsm-input{cursor:text}
.dsm-check{flex:none;appearance:auto;width:13px;height:13px;margin:0;accent-color:var(--dsw-alias-label-primary);cursor:pointer}
.dsm-detectActions{display:flex;align-items:center;gap:8px}
.dsm-detectRow .dsm-input{flex:1;min-width:0;font-size:12px;padding:4px 8px}
.dsm-detectRow .dsm-input[data-invalid="true"]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dsm-detectMeta{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:1px;max-width:44%;text-align:right}
.dsm-detectSource{font-size:10.5px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.dsm-detectDesc{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsm-detectHead{display:flex;align-items:center;gap:8px}
.dsm-detectCount{font-size:11.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dsm-tabs{display:flex;gap:4px;padding:3px;border-radius:9px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsm-stroke)}
.dsm-tabBtn{appearance:none;flex:1;font:inherit;font-size:12.5px;padding:6px 10px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsm-tabBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-tabBtn[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-weight:600}

/* folder browser */
.dsm-browseList{flex:1;min-height:0;overflow-y:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:4px}
.dsm-browseItem{appearance:none;display:flex;align-items:center;gap:8px;width:100%;text-align:left;font:inherit;font-size:12.5px;padding:6px 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}
.dsm-browseItem:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsm-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.dsm-crumb{appearance:none;border:0;background:transparent;font:inherit;font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:1px 3px;border-radius:4px}
.dsm-crumb:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}

/* ---- MCP module ---------------------------------------------------------
   Everything below reuses the variables defined on .dsm-view, so the two tabs
   cannot drift apart in control height, stroke or radius. Nothing here
   introduces a new unit or a hard-coded colour. */

/* A group head that also carries one action: the collapse button keeps its own
   full-width hit area, and the "+" sits outside it so a click on the action can
   never be read as a click on the header. */
.dsm-groupHeadRow{display:flex;align-items:center;gap:6px}
.dsm-groupHeadRow .dsm-groupHead{flex:1;min-width:0}
.dsm-groupAdd{appearance:none;flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:1px solid var(--dsm-stroke);border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:1;cursor:pointer;box-sizing:border-box}
.dsm-groupAdd:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsm-stroke-strong);color:var(--dsw-alias-label-primary)}

/* The endpoint line: a command line or a URL, one line, monospaced so two
   arguments do not read as prose. It sits between identity and description
   because "what does this connect to" is the first question about a server. */
.dsm-mcpEndpoint{min-width:0;font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* A paused row is still shown, but dimmed: its switches do nothing until the
   restore question is answered, and pretending otherwise would be a lie. */
.dsm-card[data-paused="true"]{opacity:.6}

/* The argument list is one argument per line, so it is a textarea rather than a
   row per argument: forty positional flags are a paragraph, not a form. */
.dsm-argsArea{min-height:76px}

/* Dynamic key/value rows, matching the official connectors dialog's geometry:
   the key column is narrower than the value column, and the trailing controls
   keep their size so the fields never jitter as rows are added. */
.dsm-rows{display:flex;flex-direction:column;gap:6px}
.dsm-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) auto auto;gap:6px;align-items:center}
.dsm-row .dsm-input{font-size:12px;padding:5px 8px}
.dsm-checkLabel{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;cursor:pointer}
/* A dashed add control, so it reads as "append" rather than as a real action. */
.dsm-dashedBtn{appearance:none;width:100%;height:28px;font:inherit;font-size:12px;border:1px dashed var(--dsm-stroke-strong);border-radius:var(--dsm-tool-radius);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;box-sizing:border-box}
.dsm-dashedBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsm-dashedBtn:disabled{opacity:.5;cursor:default}

/* Form problems: a list inside the error banner, which is where the official
   connectors dialog puts them too. */
.dsm-problemList{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px;font-size:11.5px;line-height:1.6}

/* Official-sync MCP tab */
.dsm-mcpPane{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow-y:auto;padding-right:2px}
.dsm-mcpHead{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsm-mcpTitleBlock{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 240px}
.dsm-mcpTitle{margin:0;font-size:20px;font-weight:700;line-height:26px;letter-spacing:-.01em}
.dsm-mcpTitleBlock .dsm-hint{margin:0}
.dsm-mcpList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;min-width:0}
.dsm-mcpRow{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--dsm-stroke);border-radius:10px;background:transparent;min-width:0}
.dsm-mcpRow:hover{border-color:var(--dsm-stroke-strong)}
.dsm-mcpRowMain{appearance:none;flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;border:0;background:transparent;padding:0;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:6px}
.dsm-mcpRowMain:disabled{cursor:default}
.dsm-mcpRowMain:disabled .dsm-mcpRowName{color:var(--dsw-alias-label-secondary)}
.dsm-mcpRowTitle{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.dsm-mcpRowName{font-weight:650;font-size:13.5px;overflow-wrap:anywhere}
.dsm-mcpRowError{font-size:11.5px;line-height:1.5;color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}
.dsm-mcpRuntime{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.dsm-mcpRuntimeDetail{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.dsm-mcpRowActions{flex:none;display:flex;align-items:center;gap:6px;padding-top:2px}
.dsm-mcpEditor{display:flex;flex-direction:column;gap:10px;min-width:0}
.dsm-mcpEditorHead{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.dsm-mcpEditorTitle{margin:0;font-size:16px;font-weight:650;line-height:22px;overflow-wrap:anywhere}
.dsm-mcpMode{display:flex;align-items:center}
.dsm-mcpMode .dsm-tabs{flex:none}
.dsm-mcpMode .dsm-tabBtn{flex:none;min-width:64px}
.dsm-mcpJsonPane{display:flex;flex-direction:column;gap:8px;min-width:0}
.dsm-mcpEditor p.dsm-hint{margin:0}
.dsm-mcpJson{min-height:320px;font-size:12px;line-height:1.6;white-space:pre;tab-size:2;overflow:auto;resize:vertical}
.dsm-mcpJsonTools{display:flex;align-items:flex-start;gap:8px;flex-wrap:wrap}
.dsm-mcpExamples{font-size:12px;min-width:0;flex:1 1 240px}
.dsm-mcpExamples summary{cursor:pointer;color:var(--dsw-alias-label-secondary);user-select:none}
.dsm-mcpExampleList{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.dsm-mcpExampleItem{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid var(--dsm-stroke);border-radius:8px;min-width:0}
.dsm-mcpExampleHead{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dsm-mcpExample{max-height:170px;overflow:auto;margin:0;font-size:11px;line-height:1.55}
.dsm-mcpProblems{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-state-error-primary)}
.dsm-mcpProblem{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;overflow-wrap:anywhere}
.dsm-mcpProblemLoc{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.dsm-mcpProblemPath{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11px;padding:0 4px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}
.dsm-mcpSecrets{display:flex;flex-direction:column;gap:8px;margin-top:4px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}
.dsm-mcpSectionTitle{margin:0;font-size:13px;font-weight:650}
.dsm-mcpSecretRow{display:flex;flex-direction:column;gap:5px;min-width:0}
.dsm-mcpSecretHead{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.dsm-mcpSecretRef{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsm-mcpSecretKind{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsm-mcpForm{display:flex;flex-direction:column;gap:10px;min-width:0}
.dsm-mcpFieldset{display:flex;flex-direction:column;gap:6px;margin:0;padding:8px 10px 10px;border:1px solid var(--dsm-stroke);border-radius:9px;min-width:0}
.dsm-mcpFieldset legend{padding:0 4px}
.dsm-mcpArgLine{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:center}
.dsm-mcpRowLine{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto auto;gap:6px;align-items:center}
.dsm-mcpRowLine .dsm-input{font-size:12px;padding:5px 8px}
.dsm-mcpEditorFoot{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
.dsm-mcpProbeText{font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsm-mcpProbeText[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
.dsm-mcpProbeText[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}
.dsm-mcpPreserved{margin:0}
.dsm-statusPill[data-tone="error"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.dsm-tag[data-tone="error"]{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.dsm-dangerButton{border-color:transparent;background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-label-primary));font-weight:600}
.dsm-dangerButton:hover:not(:disabled){background:var(--dsw-alias-state-error-primary);opacity:.9}
/* ================================================================ preview
   The preview always lives inside the workspace body, in all three modes and
   both layerings: that is the one rule that keeps the shell's global header
   uncovered, because nothing here can position against the page. A fixed box
   could; an absolutely positioned one cannot leave its positioned body.

   The body is therefore the positioning context, and the mode decides the
   geometry:
   - side + squeeze: a flex sibling, so the list gives up width and stays usable;
   - side + overlay: absolutely placed, so the list keeps its full width behind it;
   - modal: centred over the body, above a scrim that dims only the workspace;
   - full: the body's whole area, with the list hidden instead of squeezed. */
.dsm-btnSm{height:26px;padding:0 10px;font-size:12px;border-radius:7px}
.dsm-tag[data-tone="scoped"]{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-interactive-bg-hover)}
.dsm-card[data-open="true"]{border-color:var(--dsw-alias-label-tertiary)}
.dsm-body[data-detail-mode]{position:relative}
.dsm-detail{display:flex;flex-direction:column;gap:14px;min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px 20px 24px;box-sizing:border-box;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
/* side, squeezed: a flex sibling of the list column */
.dsm-body[data-detail-mode="side"][data-detail-layering="squeeze"] .dsm-detail{flex:none;width:clamp(320px,52%,640px);border-left:1px solid var(--dsw-alias-border-l1)}
/* side, covering: the list keeps its width and the preview floats over it.
   The min() against 100% matters here in a way it does not for the squeezed
   sibling: an absolute box is out of flow, so a fixed width would simply run
   past the right edge of a narrow body instead of being capped by the layout. */
.dsm-body[data-detail-mode="side"][data-detail-layering="overlay"] .dsm-detail{position:absolute;top:0;right:0;bottom:0;z-index:2;width:min(100%,clamp(320px,52%,640px));border-left:1px solid var(--dsm-stroke-strong);box-shadow:var(--dsw-alias-shadow-lv2,-9px 0 28px rgba(0,0,0,.12))}
/* modal: centred, with a scrim that covers the workspace body only */
.dsm-body[data-detail-mode="modal"] .dsm-detail{position:absolute;z-index:3;top:50%;left:50%;transform:translate(-50%,-50%);width:min(760px,calc(100% - 48px));max-height:calc(100% - 48px);border:1px solid var(--dsm-stroke-strong);border-radius:12px;box-shadow:var(--dsw-alias-shadow-lv2,0 18px 48px rgba(0,0,0,.28))}
.dsm-detailScrim{position:absolute;inset:0;z-index:2;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.32))}
/* full: the preview replaces the list rather than squeezing it */
.dsm-body[data-detail-mode="full"] .dsm-main{display:none}
.dsm-body[data-detail-mode="full"] .dsm-detail{flex:1;width:auto;border:0}
/* The bar stays put while the body scrolls under it, which is what keeps the
   three view controls reachable at any scroll offset. Sticky, not fixed: it
   scrolls out of the way with its own column instead of floating over the app. */
.dsm-detailBar{position:sticky;top:-12px;z-index:1;flex:none;display:flex;align-items:center;gap:4px;margin:-12px -20px 0;padding:8px 20px;background:var(--dsw-alias-bg-base)}
.dsm-detailBar .dsm-iconBtn{width:28px;height:28px;border-radius:7px}
.dsm-detailHead{flex:none;display:flex;align-items:flex-start;gap:12px;min-width:0;padding-top:2px}
.dsm-detailTile{flex:none;display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9px;border:1px solid var(--dsm-stroke);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover)}
.dsm-detailMain{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
.dsm-detailNameRow{display:flex;align-items:flex-start;gap:10px;min-width:0}
.dsm-detailName{flex:0 1 auto;min-width:0;margin:0;font-size:20px;font-weight:700;line-height:26px;letter-spacing:-.01em;overflow-wrap:anywhere}
/* The tags hold their place beside the name and give up text only when the pane
   is narrower than the pair, which is what keeps the title readable. */
.dsm-detailNameRow .dsm-detailTags{flex:none;padding-top:4px}
.dsm-detailTags{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.dsm-detailTags .dsm-tag{font-size:11px;line-height:18px;padding:0 9px}
/* tabs */
.dsm-detailTabs{flex:none;display:flex;align-items:center;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsm-detailTab{appearance:none;position:relative;font:inherit;font-size:13px;padding:8px 12px;border:0;border-radius:7px 7px 0 0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}
.dsm-detailTab:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsm-detailTab[data-active="true"]{color:var(--dsw-alias-label-primary);font-weight:600}
.dsm-detailTab[data-active="true"]::after{content:"";position:absolute;left:8px;right:8px;bottom:-1px;height:2px;border-radius:2px;background:var(--dsw-alias-label-primary)}
/* property list: one label column, one value column, values wrap rather than
   truncate so a long path is readable without hovering for the tooltip */
.dsm-detailProps{flex:none;display:flex;flex-direction:column;gap:0;margin:0}
.dsm-detailProp{display:grid;grid-template-columns:minmax(88px,132px) minmax(0,1fr);gap:4px 16px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dsm-detailProp:last-of-type{border-bottom:0}
.dsm-detailPropLabel{margin:0;font-size:12.5px;color:var(--dsw-alias-label-tertiary)}
.dsm-detailPropValue{margin:0;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;user-select:text}
.dsm-detailPropValue[data-mono="true"]{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.dsm-detailHint{flex:none;margin:0;padding:9px 11px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
/* body region: heading bar plus either rendered Markdown or the editor */
.dsm-detailBody{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px}
.dsm-detailBodyBar{flex:none;display:flex;align-items:center;gap:8px;min-width:0}
.dsm-detailBodyTitle{margin:0;font-size:13.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsm-detailBodyState{padding:16px 0;font-size:12.5px;color:var(--dsw-alias-label-tertiary)}
.dsm-detailBodyState[data-tone="error"]{color:var(--dsw-alias-state-error-primary)}
.dsm-detailMarkdown{flex:none;min-width:0}
.dsm-rulePath{display:block;min-width:0;font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsm-groupHint{margin:0;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
.dsm-ruleInfo{display:flex;flex-direction:column;gap:10px;min-width:0}
.dsm-ruleInfoTitle{margin:0;font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary)}
.dsm-ruleInfoBudget{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover)}
.dsm-ruleInfoBudgetLine{margin:0;font-size:12px;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.dsm-ruleInfoHint{margin:0;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-tertiary)}
.dsm-ruleInfoText{margin:0;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
.dsm-ruleInfoList{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:4px}
.dsm-ruleBudgetBar{height:4px;border-radius:2px;background:var(--dsw-alias-border-l1);overflow:hidden}
.dsm-ruleBudgetFill{height:100%;border-radius:2px;background:var(--dsw-alias-label-secondary)}
.dsm-ruleInfoBudget[data-tone="warn"] .dsm-ruleBudgetFill{background:var(--dsw-alias-state-warn-primary)}
.dsm-ruleInfoBudget[data-tone="error"] .dsm-ruleBudgetFill{background:var(--dsw-alias-state-error-primary)}
.dsm-ruleWarnings{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px}
.dsm-ruleBody{min-height:220px}
.dsm-ruleFrontmatter{min-height:96px;font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:12px}
.dsm-detailEditor{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:12px;line-height:1.7;min-height:320px;resize:vertical;width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);outline:none;box-sizing:border-box;tab-size:2}
.dsm-detailEditor:focus{border-color:var(--dsw-alias-label-secondary)}
.dsm-detailError{margin:0;font-size:11.5px;color:var(--dsw-alias-state-error-primary)}

/* the view-mode popover: an icon, the label, and a tick on the current choice.
   The tick's column exists on every row so the labels never shift between a
   checked and an unchecked item. */
.dsm-modeItem{display:flex;align-items:center;gap:9px;min-width:176px;padding:7px 9px}
.dsm-modeGlyph{flex:none;display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;color:var(--dsw-alias-label-secondary)}
.dsm-modeItem[data-active="true"] .dsm-modeGlyph{color:var(--dsw-alias-label-primary)}
.dsm-modeLabel{flex:1;min-width:0;text-align:left}
.dsm-modeTick{flex:none;display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;color:var(--dsw-alias-label-primary)}

/* ================================================================ markdown
   Rendering follows the host's prose rhythm rather than a reset: headings keep
   the panel's own scale, code keeps the mono face, and every surface is a theme
   token so both themes work without a per-theme rule. */
.dsm-md{display:flex;flex-direction:column;gap:10px;min-width:0;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;user-select:text}
.dsm-md > :first-child{margin-top:0}
.dsm-md > :last-child{margin-bottom:0}
.dsm-mdH1,.dsm-mdH2,.dsm-mdH3,.dsm-mdH4,.dsm-mdH5,.dsm-mdH6{margin:6px 0 0;font-weight:650;line-height:1.35;letter-spacing:-.005em}
.dsm-mdH1{font-size:20px}
.dsm-mdH2{font-size:17px}
.dsm-mdH3{font-size:15px}
.dsm-mdH4{font-size:13.5px}
.dsm-mdH5{font-size:13px}
.dsm-mdH6{font-size:12.5px;color:var(--dsw-alias-label-secondary)}
.dsm-mdP{margin:0}
.dsm-mdList{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:4px}
.dsm-mdList .dsm-mdList{padding-left:20px;margin-top:4px}
.dsm-mdLi{min-width:0}
.dsm-mdLi > .dsm-mdP{display:inline}
.dsm-mdCheck{width:12px;height:12px;margin:0 6px 0 0;vertical-align:-1px;accent-color:var(--dsw-alias-label-secondary);pointer-events:none}
.dsm-mdPre{margin:0;padding:10px 12px;border-radius:9px;border:1px solid var(--dsm-stroke);background:var(--dsw-alias-interactive-bg-hover);overflow-x:auto;max-width:100%}
.dsm-mdCode{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11.5px;line-height:1.6;white-space:pre;color:var(--dsw-alias-label-primary);display:block}
.dsm-mdInlineCode{font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:11.5px;padding:1px 5px;border-radius:5px;background:var(--dsw-alias-interactive-bg-hover);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary);white-space:pre-wrap}
.dsm-mdQuote{margin:0;padding:2px 0 2px 12px;border-left:2px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));display:flex;flex-direction:column;gap:8px;color:var(--dsw-alias-label-secondary)}
.dsm-mdRule{border:0;height:1px;margin:4px 0;background:var(--dsw-alias-border-l1)}
.dsm-mdTableWrap{max-width:100%;overflow-x:auto;border:1px solid var(--dsm-stroke);border-radius:9px}
.dsm-mdTable{border-collapse:collapse;width:100%;font-size:12px}
.dsm-mdTable th,.dsm-mdTable td{padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);text-align:left;vertical-align:top;overflow-wrap:anywhere}
.dsm-mdTable th{font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);white-space:nowrap}
.dsm-mdTable tr:last-child td{border-bottom:0}
.dsm-mdTable [data-align="center"]{text-align:center}
.dsm-mdTable [data-align="right"]{text-align:right}
.dsm-mdLink{color:var(--dsw-alias-label-primary);text-decoration:underline;text-underline-offset:2px;text-decoration-color:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2))}
.dsm-mdLink:hover{text-decoration-color:currentColor}
.dsm-mdLinkBlocked{text-decoration:none;color:var(--dsw-alias-label-secondary);cursor:default}
.dsm-md strong{font-weight:650}
.dsm-md em{font-style:italic}
.dsm-md del{text-decoration:line-through;color:var(--dsw-alias-label-tertiary)}

/* agent pane */
.dsm-agentPane{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow-y:auto;padding-right:2px}
.dsm-agentToolbar{flex:none;display:flex;align-items:center;gap:8px}
.dsm-agentOverview{flex:none;display:flex;align-items:center;gap:8px;min-width:0}
/* On-demand runtime notes: the icon is the only persistent affordance, and the
   bubble opens on hover or keyboard focus without shifting the list. */
.dsm-infoTip{position:relative;display:inline-flex;flex:none}
.dsm-infoBtn{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border-radius:50%;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;line-height:1;cursor:help}
.dsm-infoBtn:hover,.dsm-infoBtn:focus-visible{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-secondary);outline:none}
.dsm-infoPop{display:none;position:absolute;left:0;top:24px;z-index:30;width:min(360px,72vw);padding:9px 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-base);box-shadow:0 6px 20px rgba(0,0,0,.14);color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.6}
.dsm-infoTip:hover .dsm-infoPop,.dsm-infoTip:focus-within .dsm-infoPop{display:flex;flex-direction:column;gap:4px}
.dsm-infoLine{display:block}
.dsm-pre{max-height:46vh;overflow:auto;margin:0;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,var(--dsw-font-family));font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-word}
.dsm-agentWarnings{display:flex;flex-direction:column;gap:3px;min-width:0}

/* module settings page (system settings.section) */
.dsm-modulePage{--dsm-tool-h:24px;--dsm-stroke:var(--dsw-alias-border-l2);display:flex;flex-direction:column;gap:14px;min-width:0;padding:2px 0 8px;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:13px;line-height:1.45}
.dsm-moduleSection{min-width:0}
.dsm-moduleHead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.dsm-moduleTitleBlock{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 220px}
.dsm-moduleRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsm-switch{appearance:none;position:relative;width:38px;height:22px;padding:0;border-radius:11px;border:1px solid var(--dsm-stroke);background:var(--dsw-alias-bg-base);cursor:pointer;flex:none;box-sizing:border-box}
.dsm-switch[data-on="true"]{background:var(--dsw-alias-state-success-primary);border-color:transparent}
.dsm-switch:disabled{opacity:.5;cursor:default}
.dsm-switchKnob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground,var(--dsw-alias-label-primary));transition:transform .12s ease}
.dsm-switch[data-on="true"] .dsm-switchKnob{transform:translateX(16px)}
.dsm-moduleList{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;max-height:240px;overflow-y:auto}
.dsm-moduleItem{display:flex;align-items:center;gap:8px;padding:5px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;min-width:0}
.dsm-moduleItemName{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.dsm-moduleItemDesc{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsm-agentWarningsTitle{font-weight:600}
.dsm-agentWarningsList{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
`
