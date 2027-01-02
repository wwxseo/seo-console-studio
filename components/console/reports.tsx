'use client';
import { BingRelated } from './bing-insights';
import { Visitors } from './visitors';
import { ActionCenter } from './action-center';
import { Page360Drawer } from './page-360-drawer';
import { GA } from './ga';
import { Detail, RowInfo, ShareDialog, Settings, Changelog, OpenShare } from './details';
import { Accounts, Feedback } from './settings-tools';
import { ToolsPanel, Across } from './tools';
import { Experiments } from './experiments';
import { Migration } from './migration';
import { ExportData } from './exporter';
import { Bing, Yandex, ConnectPanel } from './platforms';
import { Presets, International, EditPreset, RuleEditor, ClusterInfo } from './groups';
import { Indexing } from './indexing';
import { Notes, NotesAt, ManageNote, CreateNote } from './notes';
import { Decay, GoogleUpdates } from './changes';
import { Cannibal, NewPages, Striking, RankTracking, AddTracking } from './insights';
import { Dashboard } from './dashboard';
import { useWork } from './data';
import { Ext, Modal } from './ui';
export function Report() {
  const w = useWork();
  if (!w.tab) return <Dashboard />;
  if (w.tab === 'settings_general') return <Settings />;
  if (w.tab === 'changelog') return <Changelog />;
  if (w.tab === 'report') return <OpenShare />;
  if (w.tab === 'tools') return <ToolsPanel />;
  if (w.tab === 'portfolio') return <Across />;
  if (w.tab === 'ab_tests') return <Experiments />;
  if (w.tab === 'migration') return <Migration />;
  if (w.tab === 'export') return <ExportData />;
  if (w.tab === 'visitors') return <Visitors />;
  if(w.tab==='action_center')return <ActionCenter key={w.site}/>;
  if (w.tab === 'ga4') return <GA />;
  if (w.tab === 'bing') return <Bing />;
  if (w.tab === 'yandex') return <Yandex />;
  if (w.tab === 'gmc' || w.tab === 'cloudflare') return <ConnectPanel kind={w.tab} />;
  if (w.tab === 'url_grouping') return <International />;
  if (w.tab === 'preset_trends') return <Presets />;
  if (w.tab === 'indexing') return <Indexing />;
  if (w.tab === 'notes') return <Notes />;
  if (w.tab === 'content_decay') return <Decay />;
  if (w.tab === 'google_updates') return <GoogleUpdates />;
  if (w.tab === 'new_pages') return <NewPages />;
  if (w.tab === 'striking') return <Striking />;
  if (w.tab === 'cannibal') return <Cannibal />;
  if (w.tab === 'rank_tracking') return <RankTracking key={w.site} />;
  return <Dashboard />;
}
export function Overlay({ type, value, close }: { type: string; value: any; close: () => void }) {
  const w = useWork();
  if(type==='page360')return <Page360Drawer path={value} close={close}/>;
  if (type === 'accounts') return <Accounts close={close} />;
  if (type === 'feedback') return <Feedback close={close} />;
  if (type === 'rankAdd' || type === 'rankImport')
    return (
      <AddTracking
        key={type}
        imported={type === 'rankImport'}
        initial={value.keywords || value}
        close={close}
      />
    );
  if (type === 'note') return <CreateNote initial={value || {}} close={close} />;
  if (type === 'notesAt') return <NotesAt date={value.date} notes={value.notes} close={close} />;
  if (type === 'noteManage') return <ManageNote note={value.note} remove={!!value.remove} close={close} />;
  if (type === 'clusterView') return <ClusterInfo g={value} close={close} />;
  if (
    type === 'cluster' ||
    (type === 'preset' && (value.kind === 'content' || String(value.id ?? '').startsWith('page-')))
  )
    return <RuleEditor g={value} content={type === 'preset'} close={close} />;
  if (type === 'preset') return <EditPreset g={value} close={close} />;
  if (type === 'query' || type === 'page')
    return <Detail key={type + value} type={type} value={value} close={close} />;
  if (type === 'bingRelated') return <BingRelated value={value} close={close} />;
  if (type === 'row') return <RowInfo value={value} close={close} />;
  if (type === 'share') return <ShareDialog close={close} />;
  return (
    <Modal title="Search Console Studio" close={close}>
      <button onClick={close}>返回</button>
    </Modal>
  );
}
