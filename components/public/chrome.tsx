import React from 'react';
export function useLang(){return {en:document.documentElement.lang.startsWith('en')}}
export function Paper({children}:{children:React.ReactNode}){
return <main className="press" style={{height:'100dvh',overflowY:'auto'}}><header className="press-wrap" style={{display:'flex',gap:24,paddingTop:22,alignItems:'center'}}><a href="/app"><img src="/wordmark.svg" width="112" height="32" alt="Console Studio"/></a><a href="/tools/">分析工具</a><a href="/app">返回工作台</a></header>{children}</main>}
