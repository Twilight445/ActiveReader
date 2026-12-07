import { Rendition } from 'epubjs';

const DefaultViewManager = Rendition.prototype.requireManager('default');

// epub.js 0.3.93 registers an anonymous window unload listener for every book
// and never removes it. The React reader already destroys the book on unmount.
// Keep the required scroll listener without the obsolete unload handler.
export default class EpubPageManager extends DefaultViewManager {
  addEventListeners() {
    const scroller = this.settings.fullsize ? window : this.container;
    this._onScroll = this.onScroll.bind(this);
    scroller.addEventListener('scroll', this._onScroll);
  }
}
