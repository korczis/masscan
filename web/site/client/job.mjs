// A job in small: the server numbers its events and keeps them, a reader asks for what comes after
// the last number it saw. The states and the rules are those of docs/surfaces/jobs.md; the hosts
// are made up.
import { say } from './say.mjs';

const found = { 7: ['10.20.0.14', 443], 16: ['10.20.0.5', 80], 29: ['10.20.0.21', 22], 37: ['10.20.0.9', 80] };

/** Its methods work through `this`, so that the page sees each change. */
export function model(total = 40) {
  const job = {
    id: 1, state: 'queued', from: 0, sent: 0, total, kept: [], seen: [], online: true, records: 0,
    event(type, text) { this.kept.push({ seq: this.kept.length + 1, type, text }); this.read(); },
    /** The reader asks for everything after its cursor. A lost connection only delays that. */
    read() { if (this.online) this.seen = [...this.kept]; },
    step() {
      if (this.state === 'queued') { this.state = 'running'; this.event('state', 'running'); return; }
      if (this.state !== 'running') return;
      this.sent += 1;
      if (found[this.sent]) { this.records += 1; this.event('record', say('{1}, port {2} is open', found[this.sent][0], String(found[this.sent][1]))); }
      if (this.sent % 8 === 0) this.event('progress', say('{1} %, {2} of {3} probes', Math.round(this.sent / total * 100), this.sent, total));
      if (this.sent === total) { this.state = 'succeeded'; this.event('state', 'succeeded'); }
    },
    cancel() { this.state = 'cancelled'; this.event('state', say('cancelled after {1} probes; resumable', this.sent)); },
    /** A resumed scan is a new job with events of its own, from the next probe. */
    resume() { Object.assign(this, { id: this.id + 1, state: 'queued', from: this.sent, kept: [], seen: [], online: true }); this.event('state', say('queued, from probe {1}', this.sent + 1)); },
    link() { this.online = !this.online; this.read(); },
    ended() { return ['succeeded', 'cancelled'].includes(this.state); },
  };
  job.event('state', 'queued');
  return job;
}
