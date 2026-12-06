import ora, { type Ora } from 'ora'
import pc from 'picocolors'

export function printJson(data: unknown): void {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n')
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return m > 0 ? `${m}m ${s}d` : `${s}d`
}

export interface ProgressUI {
  spinner: Ora | null
  onStep: (step: string, details?: string) => void
  onProgress: (step: string, progress: number, message?: string) => void
  onExportProgress: (progress: number, message?: string) => void
  succeed: (msg: string) => void
  fail: (msg: string) => void
  stop: () => void
}

export function createProgressUI(initialText: string, jsonMode: boolean): ProgressUI {
  const spinner = jsonMode ? null : ora(initialText).start()
  return {
    spinner,
    onStep: (step, details) => {
      if (spinner) spinner.text = pc.cyan(`[${step}] `) + (details ?? '')
    },
    onProgress: (step, prog, msg) => {
      if (spinner) {
        const pct = Math.round(prog * 100)
        spinner.text = pc.cyan(`[${step} ${pct}%] `) + (msg ?? '')
      }
    },
    onExportProgress: (prog, msg) => {
      if (spinner) {
        const pct = Math.round(prog * 100)
        spinner.text = pc.cyan(`[export ${pct}%] `) + (msg ?? '')
      }
    },
    succeed: (msg) => {
      spinner?.succeed(pc.green(msg))
    },
    fail: (msg) => {
      spinner?.fail(pc.red(msg))
    },
    stop: () => {
      spinner?.stop()
    }
  }
}
