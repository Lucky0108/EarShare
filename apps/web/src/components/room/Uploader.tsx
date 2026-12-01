'use client'
import { useRef, useState } from 'react'
import { IconUpload } from '../icons'
import { uploadTrack } from '@/lib/upload'
import { LinkImport } from './LinkImport'
import { useCan, useRoomContext, useRoomState } from './RoomContext'

interface Job {
  id: number
  name: string
  progress: number
  error?: string
}

let nextJobId = 0

export function Uploader() {
  const { serverUrl, deviceId } = useRoomContext()
  const code = useRoomState((s) => s.room?.code)
  const can = useCan('upload')
  const input = useRef<HTMLInputElement>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [over, setOver] = useState(false)

  const patch = (id: number, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...p } : j)))

  const start = (files: FileList | File[]) => {
    if (!code) return
    for (const file of Array.from(files)) {
      const id = ++nextJobId
      setJobs((js) => [...js, { id, name: file.name, progress: 0 }])
      uploadTrack({ serverUrl, code, deviceId, file, onProgress: (progress) => patch(id, { progress }) })
        .then(() => setJobs((js) => js.filter((j) => j.id !== id)))
        .catch((err: Error) => patch(id, { error: err.message }))
    }
  }

  if (!can) {
    return <p className="rounded-2xl border border-dashed border-line px-4 py-4 text-center text-sm text-muted">Only the host can add songs right now.</p>
  }

  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); start(e.dataTransfer.files) }}
        className={`flex flex-col items-center gap-1.5 rounded-2xl border-[1.5px] border-dashed p-5 transition ${over ? 'border-accent bg-accent/8' : 'border-line-strong hover:border-muted'}`}>
        <IconUpload />
        <span className="text-sm font-semibold">Add songs</span>
        <span className="text-xs text-muted">Tap to choose or drop files · MP3, M4A, WAV, OGG, FLAC up to 30 MB</span>
      </button>
      <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac" multiple hidden
        onChange={(e) => { if (e.target.files) start(e.target.files); e.target.value = '' }} />
      <LinkImport />
      {jobs.map((j) => (
        <div key={j.id} className="flex flex-col gap-1.5 rounded-[14px] bg-surface px-3.5 py-3">
          <div className="flex justify-between gap-3 text-[13px]">
            <span className="truncate">{j.name}</span>
            {j.error ? (
              <button type="button" className="text-muted hover:text-text" onClick={() => setJobs((js) => js.filter((x) => x.id !== j.id))}>Dismiss</button>
            ) : (
              <span className="text-muted tabular-nums">{Math.round(j.progress * 100)}%</span>
            )}
          </div>
          {j.error ? (
            <p role="alert" className="text-xs text-danger">{j.error}</p>
          ) : (
            <div className="h-1 rounded-full bg-line"><div className="h-1 rounded-full bg-peer transition-[width]" style={{ width: `${j.progress * 100}%` }} /></div>
          )}
        </div>
      ))}
    </div>
  )
}
