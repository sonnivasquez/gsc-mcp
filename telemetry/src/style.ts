export const css = `
*{box-sizing:border-box}body{margin:0;background:#f5f7fb;color:#14223e;font:15px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header{background:white;border-bottom:1px solid #dde4ee}header div,main{width:min(1160px,92%);margin:auto}
header div,header b,.title,.row,.axis{display:flex;align-items:center;gap:12px}
header div{min-height:70px}header b{font-size:18px;letter-spacing:-.6px}header small{border-left:1px solid #d8dfeb;padding-left:12px}
.state{margin-left:auto;color:#216255;font-size:13px;font-weight:600}.mid{color:#915207}.high{color:#a22c27}
main{padding:36px 0}h1,h2,h3,p{margin:0}h1{font-size:clamp(26px,4vw,36px);letter-spacing:-1.4px}
h2{font-size:21px;letter-spacing:-.55px}h3{font-size:16px;letter-spacing:-.3px}
h2 small{padding-left:10px;font-weight:500;letter-spacing:0}
p,small,footer,.axis{color:#53637c;font-size:14px}p{margin-top:4px}
.title,.row,.axis{justify-content:space-between}.title{flex-wrap:wrap}
section{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:17px 0 32px}
.pilot{margin:18px 0 0;border-left:4px solid #234bd6;background:#eaf0ff;padding:15px 20px;border-radius:0 10px 10px 0}
.pilot b{color:#153fa8}.pilot p{color:#314667}
.stats{grid-template-columns:repeat(4,1fr);margin:24px 0 16px}
article{padding:22px 24px;background:white;border:1px solid #dfe5ee;border-radius:14px}
strong{display:block;font-size:36px;line-height:1.2;letter-spacing:-1.3px;margin-top:10px}
.stats article:first-child strong{color:#224bcc}.stats small{font-weight:600}
.trend{margin-bottom:30px}.plot{display:flex;gap:1%;height:160px;margin:25px 0 9px;background:repeating-linear-gradient(#e6ebf3 0 1px,transparent 1px 25%);border-bottom:1px solid #dae0eb}
.column{position:relative;flex:1;display:flex;align-items:end}.column span{width:100%;background:#4164d9;border-radius:4px 4px 0 0}
.column:is(:hover,:focus) span{background:#173890}
.column:is(:hover,:focus):after{content:attr(aria-label);position:absolute;top:-24px;left:50%;transform:translateX(-50%);background:#14223e;color:white;padding:4px 9px;border-radius:5px;font-size:12px;white-space:nowrap;z-index:1}
.column:first-child:after{transform:none;left:0}.column:last-child:after{left:auto;right:0;transform:none}
.row{margin-top:17px;font-size:14px}.meter{margin-top:7px;height:7px;border-radius:5px;background:#edf1f8}
.meter i{display:block;height:100%;border-radius:5px;background:#4164d9}article:nth-child(3n) i{background:#178575}
.gap{padding:16px 0}footer{padding-top:20px;border-top:1px solid #dfe5ee}
@media(max-width:850px){section,.stats{grid-template-columns:repeat(2,1fr)}article{padding:18px}}
@media(max-width:580px){header small{display:none}header b{font-size:16px}.state{font-size:11px}
section{grid-template-columns:1fr;gap:10px}.stats article{padding:14px}strong{font-size:29px}
.title{gap:0}main{padding-top:20px}p,small{font-size:13px}.axis{font-size:11px;gap:2px}.plot{height:120px}.trend h2{font-size:17px}}
`;
