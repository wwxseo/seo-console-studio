import {pollBing} from '../lib/seo/bing-sources';
import {checkReceipts} from '../lib/seo/indexnow-center';
import { runIndexNow } from '../lib/seo/indexnow';
import {runReviews} from '../lib/seo/journal';
import { runIndexRotation } from '../lib/seo/index-rotation';
import { runDueMail } from '../lib/seo/daily';
import { refreshSearchHistory } from '../lib/seo/refresh';
import { dateAt } from '../lib/seo/store';
export function ready(now: Date) {
  const tz = new Date(now.getTime() + 8 * 3600000);
  return tz.getUTCHours() >= 9;
}
export function startBackground(env: Cloudflare.Env) {
  let busy = false,
    finished = '',
    retryDay = '',
    stop = false;
  async function cycle() {
    if (busy || stop || !ready(new Date())) return;
    busy = true;
    try {
      try {
        for (let i = 0; i < 100 && !stop; i++) {
          const mail = await runDueMail(env, 'owner');
          if (mail.failed) console.warn('Mail check failed');
          if (!mail.remaining) break;
        }
      } catch {
        console.warn('Mail check incomplete');
      }
      const today = dateAt();
      if (finished !== today) {
        const call = (action: string) => refreshSearchHistory(env, 'owner', { action });
        let s = await call('status');
        if (s.retryable && retryDay !== today) {
          retryDay = today;
          s = await call('retry');
        }
        for (let i = 0; i < s.total && !stop && s.state === 'pending' && dateAt() === today; i++)
          s = await call('next');
        if (s.state === 'running' || s.state === 'pending' || dateAt() !== today) return;
        if (s.failed === 0 || retryDay === today) finished = today;
        console.log('Daily refresh', today, s.complete, s.failed, s.warnings);
      }
    } catch {
      console.warn('Daily check incomplete; retrying later');
    } finally {
      busy = false;
    }
  }
  let rotating = false;
  const indexTimer = setInterval(async () => {
    if (stop || rotating) return;
    rotating = true;
    try {
      await runReviews(env,'owner').catch(()=>console.warn('Note reviews deferred'))
      await runIndexNow(env,'owner').catch(()=>console.warn('IndexNow deferred'))
      await pollBing(env,'owner').catch(()=>console.warn('Cloud report deferred'))
      await checkReceipts(env,'owner').catch(()=>console.warn('IndexNow checks deferred'))
      await runIndexRotation(env, 'owner');
    } catch {
      console.warn('Index rotation deferred');
    } finally {
      rotating = false;
    }
  }, 60000);
  indexTimer.unref();
  const timer = setInterval(cycle, 5 * 60000);
  timer.unref();
  const first = setTimeout(cycle, 30000);
  first.unref();
  return () => {
    stop = true;
    clearInterval(timer);
    clearInterval(indexTimer);
    clearTimeout(first);
  };
}
