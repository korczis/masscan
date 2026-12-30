// The cinema: an example session, played back line by line. What it plays is docs/generated/demo.json,
// and its text version stands under the player.
import { data, frame, query, still } from './address.mjs';
import { say } from './say.mjs';

export const player = () => {
  let timer;
  return {
    ...frame,
    scenes: [], scene: Number(query.get('scene', 1)) - 1, at: 0, letters: 0, playing: false, speed: 1,
    init() { this.start(async () => { if (!this.scenes.length) await this.load(); }); },
    async load() {
      this.scenes = (await data('demo.json')).scenes;
      this.scene = Math.min(Math.max(this.scene, 0), this.scenes.length - 1);
      this.$watch('playing', () => this.run());
      if (still) this.jump(this.steps.length); else this.playing = true;
    },
    get steps() { return this.scenes[this.scene]?.steps ?? []; },
    /** The steps on the stage; the last one may still be being typed. */
    get stage() {
      return this.steps.slice(0, this.at + 1).filter((_, i) => i < this.at || this.letters).map((step, i) => ({ ...step, i, text: i < this.at ? step.text : step.text.slice(0, this.letters) }));
    },
    get says() { return say('{1} of {2}', Math.min(this.at + 1, this.steps.length), this.steps.length); },
    run() {
      clearTimeout(timer);
      if (!this.playing) return;
      const step = this.steps[this.at];
      if (!step) { this.playing = false; return; }
      // A person types; a program answers in larger pieces, so that a long answer does not bore.
      this.letters += step.who === 'you' ? 2 : Math.max(4, Math.ceil(step.text.length / 40));
      const whole = this.letters >= step.text.length;
      if (whole) [this.at, this.letters] = [this.at + 1, 0];
      this.$nextTick(() => { this.$refs.stage.scrollTop = this.$refs.stage.scrollHeight; });
      timer = setTimeout(() => this.run(), (whole ? 900 : 32) / this.speed);
    },
    jump(to) {
      this.playing = false;
      [this.at, this.letters] = [Math.min(Math.max(Number(to), 0), this.steps.length), 0];
    },
    choose(i) {
      [this.scene, this.at, this.letters] = [i, 0, 0];
      query.set('scene', String(i + 1));
      if (still) this.jump(this.steps.length); else { this.playing = true; this.run(); }
    },
    toggleplay() {
      if (this.at >= this.steps.length) this.at = 0;
      this.playing = !this.playing;
    },
    key(event) {
      const act = { ' ': () => this.toggleplay(), ArrowRight: () => this.jump(this.at + 1), ArrowLeft: () => this.jump(this.at - 1) }[event.key];
      if (act && event.target === event.currentTarget) { event.preventDefault(); act(); }
    },
  };
};
