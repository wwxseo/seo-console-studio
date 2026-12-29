// Shared by the encrypted viewer, preview, PDF and standalone HTML.
export const paperCSS = `
.paper-report{box-sizing:border-box;color-scheme:light;max-width:1040px;width:100%;padding:32px 24px 40px;background:#f6f8fc;margin:0 auto;color:#1f1f1f;font:400 14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;text-align:left}
.paper-report *{box-sizing:border-box}
.paper-report header{display:block;position:static;padding:0;color:#666;font-size:13px;line-height:1.7;background:transparent;border:0;height:auto}
.paper-report header h1{color:#1f1f1f;font-size:26px;font-weight:400;line-height:1.25;letter-spacing:normal;margin:0 0 6px}
.paper-report header b{color:#1f1f1f;font-weight:600;margin-right:6px}
.paper-report .pr-message{margin-top:14px;white-space:pre-wrap;line-height:1.7}
.paper-report section{display:block;position:relative;margin:20px 0 0;min-width:0}
.paper-report .pr-box{position:relative;background:white;border-radius:6px;box-shadow:0 1px 2px rgba(60,64,67,.06),0 1px 3px 1px rgba(60,64,67,.04);min-width:0;overflow:hidden}
.paper-report .pr-box+.pr-box{margin-top:20px}
.paper-report section .exclude{position:absolute;top:-12px;right:-10px;width:26px;height:26px;border-radius:50%;color:#333;background:white;border:1px solid #ddd;box-shadow:0 2px 6px #1112;opacity:0;z-index:2}
.paper-report section:hover .exclude,.paper-report .exclude:focus-visible{opacity:1}
.paper-report .pr-box h2{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 12px;font-size:15px;line-height:1.5;font-weight:400;margin:0;color:#1f1f1f;border:0;border-bottom:1px solid #e6e6e6;padding:12px 16px;text-align:left;letter-spacing:normal;break-after:avoid}
.paper-report .pr-stats{display:grid;break-inside:avoid}
.paper-report .pr-main{grid-template-columns:repeat(4,1fr)}
.paper-report .pr-stats>div{padding:14px 16px;border-right:1px solid #e6e6e6}
.paper-report .pr-stats>div:last-child{border-right:0}
.paper-report .pr-cap{font-size:12px;color:#666;display:flex;gap:6px;align-items:center}
.paper-report .pr-switch{display:inline-block;color:#059669;font-size:12px;margin-left:6px;white-space:nowrap}
.paper-report .pr-cap i{width:10px;height:10px;border-radius:3px;background:#4285f4}
.paper-report .pr-main>div:nth-child(2) i{background:#9333ea}
.paper-report .pr-main>div:nth-child(3) i{background:#f59e0b}
.paper-report .pr-main>div:nth-child(4) i{background:#22c55e}
.paper-report .pr-value{font-size:20px;font-weight:700;line-height:1.5;margin-top:4px}
.paper-report .pr-main .pr-value{font-size:26px}
.paper-report .pr-sub{font-size:12px;margin-top:2px;color:#666}
.paper-report .pr-good{color:#059669}
.paper-report .pr-bad{color:#dc2626}
.paper-report .pr-delta{font-size:12px;margin-left:4px;white-space:nowrap}
.paper-report .pr-legend{display:flex;align-items:center;flex-wrap:wrap;font-size:12px;color:#666;gap:14px}
.paper-report .pr-legend>span{display:flex;align-items:center;gap:6px}
.paper-report .pr-legend i{width:16px;height:0;border-top-width:2px}
.paper-report .pr-calendar{position:relative;margin:20px 52px 34px 48px;font-size:12px;color:#666;break-inside:avoid}
.paper-report .pr-calendar.pr-multi{margin-right:20px}
.paper-report .pr-calendar svg{display:block;width:100%;height:100%;overflow:visible}
.paper-report .pr-axis{position:absolute;right:calc(100% + 8px);width:44px;text-align:right;transform:translateY(-50%)}
.paper-report .pr-right{left:calc(100% + 8px);right:auto;text-align:left}
.paper-report .pr-x{position:absolute;top:calc(100% + 6px);transform:translateX(-50%);white-space:nowrap}
.paper-report .pr-spot,.paper-report .pr-notes>div>span{color:#14315d;background:#d3e3fd;font-size:12px;font-weight:700;line-height:20px;min-width:20px;height:20px;text-align:center;padding:0 5px;border-radius:999px}
.paper-report .pr-spot{position:absolute;white-space:nowrap;top:0;transform:translate(-50%,-50%)}
.paper-report .pr-notes{border-top:1px solid #e6e6e6;padding:15px 16px;display:flex;flex-direction:column;gap:6px}
.paper-report .pr-notes>div{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:20px;break-inside:avoid}
.paper-report time{white-space:nowrap;color:#666}
.paper-report .pr-duo{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:20px}
.paper-report .pr-duo>section:only-child{grid-column:1/-1}
.paper-report .pr-duo .pr-box{height:100%}
.paper-report .pr-share{position:relative;display:inline-flex;justify-content:end;min-width:84px;align-items:center;isolation:isolate}
.paper-report .pr-share i{background:#9333ea18;position:absolute;right:0;height:17px;z-index:-1;border-radius:2px}
.paper-report .pr-share.pr-clicks i{background:#4285f421}
.paper-report .pr-tag{border-radius:99px;background:#eaf8ef;padding:2px 8px;font-size:12px;display:inline;line-height:1}
.paper-report .pr-tag.pr-bad{background:#fff1f2}
.paper-report .pr-muted,.paper-report [data-part] .pr-muted{color:#666;font-weight:400}
.paper-report h2 .pr-muted,.paper-report .pr-rule,.paper-report .pr-subpath{font-size:12px}
.paper-report .pr-rule,.paper-report .pr-subpath{margin-top:2px}
.paper-report code{font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;background:none;color:inherit;word-break:break-all;padding:0}
.paper-report table{font-size:14px;line-height:1.5;width:100%;border-spacing:0;border-collapse:collapse;text-align:right;table-layout:auto}
.paper-report table td,.paper-report table th{position:static;height:auto;white-space:nowrap;vertical-align:middle;text-align:right;border:0;border-bottom:1px solid #e6e6e6;color:#1f1f1f;background:transparent;padding:14px 12px;font-weight:400;line-height:1.5}
.paper-report table th{font-size:12px;color:#666;font-weight:500;padding:8px 12px}
.paper-report table tr:last-child td{border-bottom:none}
.paper-report table td:first-child,.paper-report table th:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere}
.paper-report .pr-ranking td:nth-child(8){white-space:normal;overflow-wrap:anywhere;text-align:left}
.paper-report .pr-ranking td:nth-child(3) .pr-delta{font-size:14px;margin-left:0}
.paper-report .pr-ranking td:last-child{padding-right:24px}
.paper-report .pr-ranking td:first-child{width:21.1%}
.paper-report .pr-ranking td:nth-child(8){width:33.1%}
.paper-report .pr-ranking th:nth-child(8){text-align:left}
.paper-report .pr-major td{font-weight:600}
.paper-report .pr-minor td{color:#555;font-size:13px}
.paper-report .pr-minor td:first-child{padding-left:28px}
.paper-report .pr-mini{width:90px;height:22px;display:inline-block;vertical-align:middle}
.paper-report .pr-caption{padding:10px 16px;font-size:12px;color:#666;border-top:1px solid #e6e6e6;break-before:avoid}
.paper-report .pr-heat{table-layout:fixed}
.paper-report .pr-heat tr:first-child th:first-child{width:42%}
.paper-report .pr-heat tr:nth-child(2) th,.paper-report .pr-heat th:not(:first-child),.paper-report .pr-heat td:not(:first-child){border:1px solid #fff;padding:6px 2px;text-align:center;font-size:12px}
.paper-report [data-mark="NA"]{color:#aaa}
.paper-report [data-mark="0"]{background:#f8f9fb}
.paper-report [data-mark="1"]{background:#edf1f7}
.paper-report [data-mark="2"]{background:#dfe4ec}
.paper-report [data-mark="3"]{background:#c6d3e3}
.paper-report [data-mark="4"]{background:#a1bde8}
.paper-report [data-mark="5"]{background:#2f6fe0;color:white}
.paper-report [data-mark="6"]{background:#1b4db3;color:white}
.paper-report footer{display:flex;position:static;gap:12px;justify-content:space-between;flex-wrap:wrap;margin:24px 0 0;font-size:12px;color:#666}
@media screen and (max-width:960px){
.paper-report .pr-duo{display:block}
.paper-report{padding:18px 12px}
.paper-report .pr-stats{grid-template-columns:repeat(3,1fr)!important}
.paper-report .pr-box{overflow:auto}
.paper-report table{min-width:600px}
.paper-report .pr-duo table{min-width:440px}
}
@media screen and (max-width:540px){
.paper-report .pr-stats{grid-template-columns:repeat(2,minmax(0,1fr))!important}
.paper-report .pr-stats>div{padding:10px}
.paper-report .pr-notes>div{flex-wrap:wrap}
.paper-report .pr-notes>div>div{width:100%}
.paper-report .pr-x{font-size:10px}
}
@media print{
.paper-report{print-color-adjust:exact;-webkit-print-color-adjust:exact;zoom:.69;max-width:none!important;width:100%;padding:0}
.paper-report .pr-box {overflow:visible;box-shadow:none;outline:1px solid #ddd}
.paper-report .exclude{display:none!important}
.paper-report table tr,.paper-report .pr-duo,.paper-report section[data-part="series"] h2{break-inside:avoid}
.paper-report table thead{display:table-header-group}
.paper-report .pr-caption{break-before:auto}
}
`;
