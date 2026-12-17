// Isolated in the dialog's shadow root so the AR HUD remains untouched.
export const style=`
:host{display:block;height:100%;color:#eaf1f8;font:14px/1.46 -apple-system,BlinkMacSystemFont,"Hiragino Sans",system-ui,sans-serif;--green:#65ead2;--muted:#b0c1d3;--line:#33475b}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
[hidden]{display:none!important}
#layout{display:grid;height:100%;grid-template-rows:auto minmax(0,1fr) minmax(0,1fr);padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
header,nav,.line,.group,.row,#playback{display:flex;align-items:center;gap:7px}
header{padding:7px 10px;background:#112032;min-width:0}
header b{font-size:15px;flex:auto;white-space:nowrap}
button,select,input{font:inherit;color:inherit;min-width:0;min-height:39px;border:0;border-radius:11px;padding:7px 12px;touch-action:manipulation}
select,button,input[type=text]{background:#283d52;font-weight:600}
select,button{cursor:pointer;white-space:nowrap}
button:active{transform:scale(.96)}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #fbd67a}
button:disabled{opacity:.4;cursor:default}
button.active,#apply,#save{background:var(--green);color:#092f36}
#stage{min-height:0;position:relative;overflow:hidden;display:flex;flex-direction:column;
background:radial-gradient(ellipse at 50% 58%,#fbf7e9,#d7ebed 62%,#bfd9e1);isolation:isolate}
#stage[data-light="1"]{background:radial-gradient(ellipse at 50% 58%,#ffecce,#e8b8b7)}
#stage[data-light="2"]{background:radial-gradient(ellipse at 50% 58%,#bdc7f7,#526694)}
#portrait{width:100%;min-height:0;flex:1;display:block;touch-action:none;cursor:grab}
#portrait:active{cursor:grabbing}
#playback{justify-content:center;padding:4px 8px 6px;width:100%}
#stage button,#stage select,#playback,#stage .tiny{font-size:12px;color:#153544}
#stage button,#stage select{background:#fffffff0;min-height:34px;border-radius:10px;padding:6px 9px;box-shadow:0 2px 6px #23425413}
#stage select{flex:1;max-width:185px}
#views{position:absolute;top:9px;left:9px;display:grid;gap:6px}
#zoom{writing-mode:vertical-lr;direction:rtl;position:absolute;right:7px;top:15%;height:50%;width:35px;accent-color:#137579}
#measure{position:absolute;right:8px;top:10px;color:#1a404f;font-size:12px;font-weight:650}
#stage[data-light="2"] #measure{color:white}
#progress,#status{position:absolute;left:50%;transform:translateX(-50%);bottom:59px;max-width:94%;padding:8px 13px;background:#10243bef;border-radius:12px;font-size:13px;text-align:center;pointer-events:none}
#status{width:max-content}
section{min-height:0;min-width:0;display:flex;flex-direction:column;background:#112032}
nav{flex:none;border-bottom:1px solid var(--line);padding:4px 8px 0;overflow-x:auto;overscroll-behavior:contain;scrollbar-width:none;gap:0}
nav button{font-weight:600;color:var(--muted);border-radius:0;flex:1;background:transparent;padding:9px 10px;min-height:42px;border-bottom:3px solid transparent}
nav button[aria-current="true"]{border-bottom-color:var(--green);color:var(--green)}
#edit{overflow-y:auto;overscroll-behavior:contain;padding:4px 14px 14px;flex:1;touch-action:pan-y}
#edit>div,#library>div{margin:11px auto}
#edit p{font-size:12px;color:var(--muted);margin:6px auto 14px}
#edit strong,#edit label{display:block;font-weight:600;font-size:13px}
.row label{flex:none;width:6.6em}
.row output{min-width:3.5em;text-align:right;color:var(--green);font-variant-numeric:tabular-nums}
input[type=range]{padding:0;accent-color:var(--green);flex:auto}
input[type=color]{cursor:pointer;background:#405368;padding:2px;min-height:34px;width:38px;border:0}
input[type=text]{width:100%;font-size:16px;user-select:text}
.group,.line{flex-wrap:wrap}
.group{margin-top:6px}
.group button{flex:1}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
 .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(75px,1fr));gap:6px;margin-top:6px}
.tiles button{display:grid;place-items:center;gap:3px;font-size:12px;min-height:42px;padding:5px;white-space:normal;overflow-wrap:anywhere}
.tiles button[aria-pressed="true"]{box-shadow:inset 0 0 0 2px var(--green);color:var(--green)}
.tiles button.active[aria-pressed="true"]{color:#092f36}
.tiles svg{width:32px;height:20px}
.tiles path{stroke:currentColor;fill:none;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
.options button{padding-inline:4px;min-width:0;white-space:normal;overflow-wrap:anywhere}
@media (max-width:345px){.options button{font-size:12px;padding-inline:3px}}
.swatch{background:var(--tone);width:30px;height:30px;min-height:30px;max-width:36px;border-radius:50%;box-shadow:inset 0 0 0 1px #ffffff2e}
.swatch[aria-pressed="true"]{outline:2px solid var(--green);outline-offset:2px}
.card{display:flex;align-items:center;gap:10px;width:100%;text-align:left;min-height:56px;margin-top:9px}
.card[aria-pressed="true"]{box-shadow:inset 0 0 0 2px var(--green)}
.card>i{height:37px;width:37px;flex:none;border-radius:50%;border:3px solid #ffffff65}
.card>span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
small{font-weight:400;opacity:.8}
#undo{font-size:13px}
footer{display:flex;gap:6px;align-items:center;border-top:1px solid var(--line);padding:6px 10px}
footer>button{font-size:13px;flex:1;padding:6px;min-height:37px}
#name{margin:5px 0}
#remove{flex:none}
@media (max-width:390px){header b{font-size:13px}button,select{padding:6px 8px;font-size:13px}nav button{padding:8px}#edit{padding-inline:10px}.group{gap:5px}}
@media (max-width:345px){header b{display:none}#apply{margin-left:auto}.swatch{width:25px;min-height:25px;height:25px}#edit .row label{width:5.4em}nav button{padding:5px}}
@media (orientation:landscape) and (min-width:540px),(min-width:830px){
  #layout{grid-template: auto minmax(0,1fr) / minmax(0,1fr) minmax(330px,min(43%,530px))}
  header{grid-column:1/3}
}
@media (max-height:610px){header{padding-block:3px}#edit>div{margin-block:6px}footer{padding-block:4px}}
`
