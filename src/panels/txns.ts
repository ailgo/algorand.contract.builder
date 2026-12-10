// What this browser sent, newest first. Kept here only.
import { isNetworkId } from '../../shared/networks.ts';
import { loadTxs, saveTxs } from '../store.ts';
import { explorer, h, renderPanel } from '../ui.ts';

export function txnsPanel(): HTMLElement[] {
  const list = loadTxs();
  return [h('div', { class: 'panel-body' },
    h('div', { class: 'group' }, h('h3', {}, 'Sent and tried from this browser'),
      list.length ? h('div', { class: 'row' }, h('span', { class: 'help' }, 'Kept in this browser only.'), h('span', { class: 'grow' }), h('button', { class: 'link', type: 'button', onclick: () => { saveTxs([]); renderPanel(); } }, 'clear'))
        : h('p', { class: 'help' }, 'Nothing yet.'),
      h('div', { class: 'list' }, ...list.map((t) => {
        const failed = t.status === 'failed';
        const link = !failed && isNetworkId(t.network) ? explorer(t.network, 'tx', t.id) : undefined;
        return h(failed ? 'div' : 'a', { class: `item ${failed ? 'failed' : ''}`, ...(failed ? {} : { href: link, target: '_blank', rel: 'noopener noreferrer' }) },
          h('span', { class: 'name', style: failed ? 'white-space:normal' : '' }, failed ? `✕ ${t.what}` : t.what), h('span', { class: 'meta' }, t.network),
          t.appId ? h('span', { class: 'meta mono' }, `app ${t.appId}`) : null, t.assetId ? h('span', { class: 'meta mono' }, `asset ${t.assetId}`) : null,
          h('span', { class: 'meta' }, new Date(t.at).toLocaleString()));
      }))))];
}
