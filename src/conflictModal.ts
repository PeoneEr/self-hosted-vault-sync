import { App, Modal, Notice } from 'obsidian';
import { DEFAULT_MAX_DIFF_LINES, diffLines, isProbablyText } from './diff';
import { errorMessage } from './errors';

export interface ConflictActions {
  keepLocal: () => Promise<'resolved' | 'conflict'>;
  keepServer: () => Promise<void>;
  keepBoth: () => Promise<string>;
}

/**
 * Interactive resolution modal shown when a push hits a version mismatch on
 * the server. Displays a line diff between the server copy (`-`) and the
 * local file (`+`), or file sizes for binary files, and lets the user choose
 * which version survives without leaving the file wedged.
 */
export class ConflictModal extends Modal {
  private diffContainer!: HTMLElement;
  private bothButton!: HTMLButtonElement;
  private actionButtons: HTMLButtonElement[] = [];

  constructor(
    app: App,
    private path: string,
    private loadPreview: () => Promise<{ local: ArrayBuffer; server: ArrayBuffer | null }>,
    private actions: ConflictActions,
    private onDone: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.actionButtons = [];

    contentEl.createEl('h2', { text: 'Sync conflict' });
    const pathEl = contentEl.createEl('p', { text: this.path });
    pathEl.setCssStyles({ fontFamily: 'var(--font-monospace)', fontSize: '0.9em', wordBreak: 'break-all' });

    contentEl.createEl('p', {
      text: 'This file changed on both this device and the server (- server, + mine). Choose how to resolve it:',
    });

    this.diffContainer = contentEl.createDiv();
    this.diffContainer.setCssStyles({
      border: '1px solid var(--background-modifier-border)',
      borderRadius: '6px',
      padding: '8px',
      maxHeight: '320px',
      overflowY: 'auto',
      fontFamily: 'var(--font-monospace)',
      fontSize: '0.85em',
      marginBottom: '12px',
    });

    const buttonRow = contentEl.createDiv();
    buttonRow.setCssStyles({ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' });

    const laterButton = buttonRow.createEl('button', { text: 'Later' });
    laterButton.onclick = () => this.close();

    this.bothButton = buttonRow.createEl('button', { text: 'Keep both' });
    this.bothButton.onclick = () => {
      void this.runAction(async () => {
        const copyPath = await this.actions.keepBoth();
        new Notice(`Saved local copy as ${copyPath}`);
        this.close();
      });
    };

    const serverButton = buttonRow.createEl('button', { text: 'Use server version', cls: 'mod-warning' });
    serverButton.onclick = () => {
      void this.runAction(async () => {
        await this.actions.keepServer();
        new Notice(`Updated ${this.path} from server`);
        this.close();
      });
    };

    const localButton = buttonRow.createEl('button', { text: 'Keep my version', cls: 'mod-cta' });
    localButton.onclick = () => {
      void this.runAction(async () => {
        const res = await this.actions.keepLocal();
        if (res === 'conflict') {
          new Notice('Server file changed again — review the updated diff and try again.');
          await this.refreshPreview();
          return;
        }
        new Notice(`Synced your version of ${this.path}`);
        this.close();
      });
    };

    this.actionButtons = [laterButton, this.bothButton, serverButton, localButton];
    void this.refreshPreview();
  }

  onClose(): void {
    this.contentEl.empty();
    this.onDone();
  }

  private setButtonsDisabled(disabled: boolean): void {
    for (const btn of this.actionButtons) {
      btn.disabled = disabled;
    }
  }

  private async runAction(fn: () => Promise<void>): Promise<void> {
    this.setButtonsDisabled(true);
    try {
      await fn();
    } catch (e) {
      new Notice(`Conflict resolution failed: ${errorMessage(e)}`);
    } finally {
      this.setButtonsDisabled(false);
    }
  }

  private async refreshPreview(): Promise<void> {
    this.diffContainer.empty();
    this.diffContainer.createEl('p', { text: 'Loading diff…' });

    try {
      const { local, server } = await this.loadPreview();
      this.diffContainer.empty();
      this.bothButton.setCssStyles({ display: server === null ? 'none' : '' });

      if (server === null) {
        this.diffContainer.createEl('p', {
          text: 'This file was deleted on the server while you had local edits.',
        });
        return;
      }

      if (!isProbablyText(local) || !isProbablyText(server)) {
        this.diffContainer.createEl('p', {
          text: `Binary or non-UTF-8 file — cannot render a line diff (server: ${server.byteLength} bytes, local: ${local.byteLength} bytes).`,
        });
        return;
      }

      const decoder = new TextDecoder('utf-8');
      const serverText = decoder.decode(server);
      const localText = decoder.decode(local);
      const { lines, truncated } = diffLines(serverText, localText);

      if (lines.length === 0) {
        this.diffContainer.createEl('p', {
          text: 'No textual differences (files may differ in line endings or trailing whitespace).',
        });
        return;
      }

      for (const line of lines) {
        const prefix = line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  ';
        const row = this.diffContainer.createDiv({ text: `${prefix}${line.text}` });
        row.setCssStyles({
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          padding: '1px 4px',
        });
        if (line.type === 'add') {
          row.setCssStyles({ backgroundColor: 'rgba(46, 160, 67, 0.2)' });
        } else if (line.type === 'remove') {
          row.setCssStyles({ backgroundColor: 'rgba(248, 81, 73, 0.2)' });
        }
      }

      if (truncated) {
        const note = this.diffContainer.createEl('p', {
          text: `Diff truncated after ${DEFAULT_MAX_DIFF_LINES} lines.`,
        });
        note.setCssStyles({ color: 'var(--text-muted)', marginTop: '6px' });
      }
    } catch (e) {
      this.diffContainer.empty();
      this.diffContainer.createEl('p', { text: `Failed to load diff: ${errorMessage(e)}` });
    }
  }
}
