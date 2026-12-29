import React from 'react';
import { createRoot } from 'react-dom/client';
import Console from '../components/console/workspace';
import { ToolsHome, GraphPage } from '../components/public/graphs';
import './globals.css';
import './press.css';
import './standalone.css';
const route = location.pathname.replace(/\/+$/, '');
createRoot(document.getElementById('root')!).render(
  route === '/tools' ? (
    <ToolsHome />
  ) : route === '/tools/topic-graph' || route === '/tools/versus-graph' ? (
    <GraphPage versus={route.endsWith('versus-graph')} />
  ) : (
    <Console />
  ),
);
