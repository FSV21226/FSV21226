import { useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'
import {
  AlertCircle,
  Airplay,
  Cast,
  Captions,
  ChevronDown,
  Expand,
  LoaderCircle,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { loadFrembedSource } from '../services/api'
import { findPremiumHlsSources } from '../services/hlsScraper'
import type { HlsSource, ProgressLecture } from '../types'

type Props = {
  title: string
  serieId: string
  tmdbId?: number
  season?: number
  episode?: number
  directUrl?: string
  onProgress?: (lecture: ProgressLecture) => void
}

type ExternalSource = {
  id: 'frembed' | 'vidrock' | 'cinesrc' | 'mostream'
  label: string
  url: string
}

type CaptionTrack = {
  id: number
  label: string
}

function isVidzyUrl(url?: string) {
  if (!url) return false
  try {
    const hostname = new URL(url).hostname.toLowerCase()
    return hostname === 'vidzy.org' || hostname === 'www.vidzy.org'
  } catch {
    return false
  }
}

function isIOSDevice() {
  const userAgent = navigator.userAgent || ''
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

type RemotePlaybackLike = {
  state?: 'connecting' | 'connected' | 'disconnected'
  watchAvailability?: (
    callback: (available: boolean) => void,
  ) => Promise<number>
  cancelWatchAvailability?: (id: number) => Promise<void>
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
  prompt: () => Promise<void>
}

type WirelessVideo = HTMLVideoElement & {
  remote?: RemotePlaybackLike
  webkitShowPlaybackTargetPicker?: () => void
  webkitEnterFullscreen?: () => void
  webkitExitFullscreen?: () => void
  webkitDisplayingFullscreen?: boolean
}

type CastSessionLike = {
  loadMedia: (request: unknown) => Promise<unknown>
}

type CastContextLike = {
  setOptions: (options: {
    receiverApplicationId: string
    autoJoinPolicy: string
  }) => void
  getCurrentSession: () => CastSessionLike | null
  requestSession: () => Promise<CastSessionLike>
  addEventListener: (
    eventType: string,
    listener: (event: { sessionState?: string }) => void,
  ) => void
  removeEventListener: (
    eventType: string,
    listener: (event: { sessionState?: string }) => void,
  ) => void
}

type CastWindow = Window & {
  chrome?: {
    cast?: {
      AutoJoinPolicy: { ORIGIN_SCOPED: string }
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: string
        MediaInfo: new (contentId: string, contentType: string) => {
          streamType?: string
        }
        LoadRequest: new (mediaInfo: unknown) => {
          autoplay?: boolean
        }
        StreamType: { BUFFERED: string }
      }
      framework: {
        CastContext: { getInstance: () => CastContextLike }
        CastContextEventType: { SESSION_STATE_CHANGED: string }
        SessionState: {
          NO_SESSION: string
          SESSION_STARTED: string
          SESSION_RESUMED: string
          SESSION_ENDED: string
        }
      }
    }
  }
  __onGCastApiAvailable?: (available: boolean) => void
}

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00'
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const seconds = Math.floor(value % 60)
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${minutes}:${String(seconds).padStart(2, '0')}`
}

function buildFrembedUrl(
  id: number,
  seasonNumber?: number,
  episodeNumber?: number,
) {
  const query = new URLSearchParams({ id: String(id), version: 'VF' })
  const isTv = seasonNumber !== undefined && episodeNumber !== undefined
  const path = isTv ? 'series' : 'films'
  if (isTv) {
    query.set('sa', String(seasonNumber))
    query.set('epi', String(episodeNumber))
  }
  return `https://frembed.blog/${path}?${query.toString()}`
}

function buildExternalSources(
  id: number,
  seasonNumber?: number,
  episodeNumber?: number,
) {
  const isTv = seasonNumber !== undefined && episodeNumber !== undefined
  if (isTv) {
    return [
      {
        id: 'vidrock' as const,
        label: 'Vidrock',
        url: `https://vidrock.ru/tv/${id}/${seasonNumber}/${episodeNumber}`,
      },
      {
        id: 'cinesrc' as const,
        label: 'CineSrc',
        url: `https://cinesrc.st/embed/tv/${id}?quality=1080&autonext=false&s=${seasonNumber}&e=${episodeNumber}`,
      },
      {
        id: 'mostream' as const,
        label: 'MoStream',
        url: `https://mostream.us/embed.php?tmdb=${id}&s=${seasonNumber}&e=${episodeNumber}`,
      },
    ]
  }
  return [
    {
      id: 'vidrock' as const,
      label: 'Vidrock',
      url: `https://vidrock.ru/movie/${id}`,
    },
    {
      id: 'cinesrc' as const,
      label: 'CineSrc',
      url: `https://cinesrc.st/embed/movie/${id}?quality=1080&autonext=false`,
    },
    {
      id: 'mostream' as const,
      label: 'MoStream',
      url: `https://mostream.us/embed.php?tmdb=${id}`,
    },
  ]
}

export default function HlsPlayer({
  title,
  serieId,
  tmdbId,
  season,
  episode,
  directUrl,
  onProgress,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const controlsTimerRef = useRef<number | null>(null)
  const lastSavedRef = useRef(0)
  const [sources, setSources] = useState<HlsSource[]>([])
  const [sourceIndex, setSourceIndex] = useState(0)
  const [externalSources, setExternalSources] = useState<ExternalSource[]>([])
  const [selectedSource, setSelectedSource] = useState('hls')
  const [qualityIndex, setQualityIndex] = useState(-1)
  const [levels, setLevels] = useState<Array<{ height?: number }>>([])
  const [captionTracks, setCaptionTracks] = useState<CaptionTrack[]>([])
  const [captionIndex, setCaptionIndex] = useState(-1)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false)
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false)
  const [captionMenuOpen, setCaptionMenuOpen] = useState(false)
  const [hlsUnavailable, setHlsUnavailable] = useState(false)
  const [airPlayAvailable, setAirPlayAvailable] = useState(false)
  const [castAvailable, setCastAvailable] = useState(false)
  const [castConnected, setCastConnected] = useState(false)
  const [castSdkReady, setCastSdkReady] = useState(false)
  const externalSourcesRef = useRef<ExternalSource[]>([])
  const pendingExternalFallbackRef = useRef(false)
  const remotePlaybackRef = useRef<RemotePlaybackLike | null>(null)
  const castContextRef = useRef<CastContextLike | null>(null)
  externalSourcesRef.current = externalSources
  const selectedExternal = externalSources.find(
    (source) => source.id === selectedSource,
  )
  const iosDevice = isIOSDevice()

  useEffect(() => {
    const video = videoRef.current as WirelessVideo | null
    const remote = video?.remote || null
    remotePlaybackRef.current = remote
    setAirPlayAvailable(
      typeof video?.webkitShowPlaybackTargetPicker === 'function',
    )
    setCastAvailable(Boolean(remote))
    setCastConnected(remote?.state === 'connected')
    if (!remote) return

    let watchId: number | undefined
    const updateConnected = () =>
      setCastConnected(remote.state === 'connected')
    const updateAvailability = (available: boolean) =>
      setCastAvailable(available)
    remote.addEventListener('connecting', updateConnected)
    remote.addEventListener('connected', updateConnected)
    remote.addEventListener('disconnected', updateConnected)
    if (remote.watchAvailability) {
      void remote
        .watchAvailability(updateAvailability)
        .then((id) => {
          watchId = id
        })
        .catch(() => setCastAvailable(false))
    } else {
      setCastAvailable(false)
    }
    return () => {
      remote.removeEventListener('connecting', updateConnected)
      remote.removeEventListener('connected', updateConnected)
      remote.removeEventListener('disconnected', updateConnected)
      if (watchId !== undefined)
        void remote.cancelWatchAvailability?.(watchId)
    }
  }, [selectedSource])

  useEffect(() => {
    const win = window as CastWindow
    let cancelled = false
    const initializeCast = (available: boolean) => {
      if (cancelled || !available) return
      const cast = win.chrome?.cast
      if (!cast) return
      const context = cast.framework.CastContext.getInstance()
      context.setOptions({
        receiverApplicationId:
          cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: cast.AutoJoinPolicy.ORIGIN_SCOPED,
      })
      castContextRef.current = context
      const updateSession = (event: { sessionState?: string }) => {
        setCastConnected(
          event.sessionState ===
            cast.framework.SessionState.SESSION_STARTED ||
            event.sessionState ===
              cast.framework.SessionState.SESSION_RESUMED,
        )
      }
      context.addEventListener(
        cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
        updateSession,
      )
      setCastSdkReady(true)
      setCastConnected(Boolean(context.getCurrentSession()))
    }
    win.__onGCastApiAvailable = initializeCast
    if (win.chrome?.cast?.framework) initializeCast(true)
    else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src*="cast_sender.js"]',
      )
      const script =
        existing ||
        document.createElement('script')
      if (!existing) {
        script.src =
          'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'
        script.async = true
        document.head.appendChild(script)
      }
      script.addEventListener('error', () => setCastSdkReady(false), {
        once: true,
      })
    }
    return () => {
      cancelled = true
      if (win.__onGCastApiAvailable === initializeCast)
        delete win.__onGCastApiAvailable
    }
  }, [])

  const showControls = () => {
    setControlsVisible(true)
    if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current)
    controlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setControlsVisible(false)
    }, 3000)
  }

  useEffect(() => {
    const controller = new AbortController()
    async function findSources() {
      setLoading(true)
      setError('')
      setHlsUnavailable(false)
      pendingExternalFallbackRef.current = false
      externalSourcesRef.current = []
      setExternalSources([])
      try {
        const discovered = await findPremiumHlsSources({
          title,
          tmdbId,
          season,
          episode,
          candidates:
            directUrl && !isVidzyUrl(directUrl) ? [directUrl] : [],
        })
        const directSource =
          !discovered.length &&
          directUrl &&
          /\.m3u8(?:[?#]|$)/i.test(directUrl)
            ? [{ url: directUrl, label: 'Source directe' }]
            : []
        if (controller.signal.aborted) return
        const hlsSources = discovered.length ? discovered : directSource
        setSources(hlsSources)
        setSelectedSource(hlsSources.length ? 'hls' : '')
        if (!hlsSources.length) setHlsUnavailable(true)
        setSourceIndex(0)
        setLoading(false)

        const frembedResult = tmdbId
          ? await loadFrembedSource({ tmdbId, season, episode }).catch(
              () => ({ success: false, source: null }),
            )
          : { success: false, source: null }
        const frembedAvailable =
          frembedResult.success && frembedResult.source
        const frembed =
          frembedAvailable && tmdbId
            ? buildFrembedUrl(tmdbId, season, episode)
            : ''
        const availableExternalSources = tmdbId
          ? [
              ...(frembed
                ? [
                    {
                      id: 'frembed' as const,
                      label: 'Frembed VF',
                      url: frembed,
                    },
                  ]
                : []),
              ...buildExternalSources(tmdbId, season, episode),
            ]
          : []
        if (controller.signal.aborted) return
        setExternalSources(availableExternalSources)
        if (!hlsSources.length && availableExternalSources.length)
          setSelectedSource(availableExternalSources[0].id)
        if (
          pendingExternalFallbackRef.current &&
          availableExternalSources.length
        ) {
          pendingExternalFallbackRef.current = false
          setHlsUnavailable(true)
          setSelectedSource(availableExternalSources[0].id)
        }
        if (!hlsSources.length && !availableExternalSources.length)
          setError('Aucune source vidéo disponible pour ce contenu.')
      } catch (sourceError) {
        if (!controller.signal.aborted)
          setError(
            sourceError instanceof Error
              ? sourceError.message
              : 'Impossible de trouver une source vidéo',
          )
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void findSources()
    return () => controller.abort()
  }, [directUrl, episode, season, title, tmdbId])

  useEffect(() => {
    const video = videoRef.current
    const source = sources[sourceIndex]
    if (selectedSource !== 'hls') {
      hlsRef.current?.destroy()
      hlsRef.current = null
      setLoading(false)
      setError('')
      return
    }
    if (!video || !source) return

    hlsRef.current?.destroy()
    hlsRef.current = null
    setLoading(true)
    setError('')
    setLevels([])
    setCaptionTracks([])
    setCaptionIndex(-1)
    setQualityIndex(-1)

    const attach = (hls: Hls) => {
      hlsRef.current = hls
      hls.loadSource(source.url)
      hls.attachMedia(video)
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setLevels(hls.levels.map((level) => ({ height: level.height })))
        setLoading(false)
        void video.play().catch(() => undefined)
      })
      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        setQualityIndex(data.level)
      })
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
        setCaptionTracks(
          hls.subtitleTracks.map((track, index) => ({
            id: index,
            label: track.name || track.lang || `Sous-titre ${index + 1}`,
          })),
        )
      })
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return
        hls.destroy()
        if (sourceIndex + 1 < sources.length) {
          setSourceIndex((index) => index + 1)
          return
        }
        const fallback = externalSourcesRef.current[0]
        if (fallback) {
          setHlsUnavailable(true)
          setSelectedSource(fallback.id)
          setError('')
          return
        }
        pendingExternalFallbackRef.current = true
        setLoading(false)
        setError('Cette source HLS est indisponible.')
      })
    }

    if (Hls.isSupported()) {
      attach(new Hls({ enableWorker: true }))
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = source.url
      const fallbackToExternal = () => {
        const fallback = externalSourcesRef.current[0]
        if (fallback) {
          setHlsUnavailable(true)
          setSelectedSource(fallback.id)
          setError('')
          return
        }
        pendingExternalFallbackRef.current = true
        setLoading(false)
        setError('Cette source HLS est indisponible.')
      }
      video.addEventListener(
        'loadedmetadata',
        () => {
          setLoading(false)
          void video.play().catch(() => undefined)
        },
        { once: true },
      )
      video.addEventListener('error', fallbackToExternal, { once: true })
    } else {
      const fallback = externalSourcesRef.current[0]
      if (fallback) {
        setHlsUnavailable(true)
        setSelectedSource(fallback.id)
        setError('')
        return
      }
      pendingExternalFallbackRef.current = true
      setLoading(false)
      setError('Ce navigateur ne prend pas en charge le HLS.')
    }

    return () => {
      hlsRef.current?.destroy()
      hlsRef.current = null
    }
  }, [selectedSource, sourceIndex, sources])

  useEffect(() => {
    const video = videoRef.current as WirelessVideo | null
    const handleFullscreen = () => {
      setFullscreen(
        document.fullscreenElement === containerRef.current ||
          Boolean(video?.webkitDisplayingFullscreen),
      )
    }
    document.addEventListener('fullscreenchange', handleFullscreen)
    video?.addEventListener('webkitfullscreenchange', handleFullscreen)
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreen)
      video?.removeEventListener('webkitfullscreenchange', handleFullscreen)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.matches('input, select, textarea')) return
      const video = videoRef.current
      if (!video || selectedSource !== 'hls') return
      if (event.code === 'Space' || event.code === 'KeyK') {
        event.preventDefault()
        void togglePlay()
      } else if (event.code === 'ArrowLeft') {
        event.preventDefault()
        skip(-10)
      } else if (event.code === 'ArrowRight') {
        event.preventDefault()
        skip(10)
      } else if (event.code === 'ArrowUp') {
        event.preventDefault()
        changeVolume(Math.min(1, video.volume + 0.1))
      } else if (event.code === 'ArrowDown') {
        event.preventDefault()
        changeVolume(Math.max(0, video.volume - 0.1))
      } else if (event.code === 'KeyM') {
        event.preventDefault()
        toggleMute()
      } else if (event.code === 'KeyF') {
        event.preventDefault()
        void toggleFullscreen()
      }
      showControls()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  })

  const savePosition = () => {
    const video = videoRef.current
    if (!video || !onProgress || !Number.isFinite(video.currentTime)) return
    onProgress({
      serieId,
      title,
      season,
      episode,
      position: video.currentTime,
      duration: video.duration,
      timestamp: Date.now(),
    })
  }

  async function togglePlay() {
    const video = videoRef.current
    if (!video) return
    if (video.paused) await video.play()
    else video.pause()
  }

  function skip(seconds: number) {
    const video = videoRef.current
    if (!video) return
    video.currentTime = Math.min(
      video.duration || 0,
      Math.max(0, video.currentTime + seconds),
    )
  }

  function changeVolume(value: number) {
    const video = videoRef.current
    if (!video) return
    video.volume = value
    video.muted = value === 0
    setVolume(value)
    setMuted(value === 0)
  }

  function toggleMute() {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  const selectQuality = (index: number) => {
    const hls = hlsRef.current
    if (!hls) return
    hls.currentLevel = index
    hls.loadLevel = index
    setQualityIndex(index)
    setQualityMenuOpen(false)
  }

  const selectCaption = (index: number) => {
    const hls = hlsRef.current
    if (!hls) return
    hls.subtitleTrack = index
    setCaptionIndex(index)
    setCaptionMenuOpen(false)
  }

  async function toggleFullscreen() {
    const video = videoRef.current as WirelessVideo | null
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    if (video?.webkitDisplayingFullscreen) {
      video.webkitExitFullscreen?.()
      return
    }
    if (containerRef.current?.requestFullscreen) {
      await containerRef.current.requestFullscreen()
      return
    }
    video?.webkitEnterFullscreen?.()
  }

  const selectSource = (source: string) => {
    setSelectedSource(source)
    setSourceMenuOpen(false)
    setQualityMenuOpen(false)
    setCaptionMenuOpen(false)
  }

  const startAirPlay = () => {
    const video = videoRef.current as WirelessVideo | null
    video?.webkitShowPlaybackTargetPicker?.()
  }

  const startCast = () => {
    const context = castContextRef.current
    const source = sources[sourceIndex]
    if (context && source) {
      const cast = (window as CastWindow).chrome?.cast
      if (cast) {
        void (async () => {
          const session =
            context.getCurrentSession() || (await context.requestSession())
          const contentUrl = new URL(source.url, window.location.href).href
          const mediaInfo = new cast.media.MediaInfo(
            contentUrl,
            'application/x-mpegURL',
          )
          mediaInfo.streamType = cast.media.StreamType.BUFFERED
          const request = new cast.media.LoadRequest(mediaInfo)
          request.autoplay = true
          await session.loadMedia(request)
        })().catch(() => undefined)
        return
      }
    }
    void remotePlaybackRef.current?.prompt().catch(() => undefined)
  }

  const progress = duration ? (currentTime / duration) * 100 : 0
  const bufferedPercent = duration ? (buffered / duration) * 100 : 0

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseMove={showControls}
      onMouseLeave={() => {
        if (playing) setControlsVisible(false)
      }}
      className="group relative aspect-video overflow-hidden bg-black outline-none"
    >
      {selectedExternal ? (
        <iframe
          src={selectedExternal.url}
          title={`Lecteur ${selectedExternal.label} - ${title}`}
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox={
            iosDevice
              ? undefined
              : 'allow-scripts allow-same-origin allow-forms allow-presentation'
          }
          className="h-full w-full border-0"
        />
      ) : (
        <video
          ref={videoRef}
          playsInline
          onClick={() => void togglePlay()}
          onPlay={() => {
            setPlaying(true)
            showControls()
          }}
          onPause={() => {
            setPlaying(false)
            setControlsVisible(true)
            savePosition()
          }}
          onEnded={() => {
            setPlaying(false)
            savePosition()
          }}
          onLoadedMetadata={(event) => {
            setDuration(event.currentTarget.duration)
            setVolume(event.currentTarget.volume)
            setMuted(event.currentTarget.muted)
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget
            setCurrentTime(video.currentTime)
            if (video.buffered.length)
              setBuffered(video.buffered.end(video.buffered.length - 1))
            if (Date.now() - lastSavedRef.current > 5000) {
              lastSavedRef.current = Date.now()
              savePosition()
            }
          }}
          className="h-full w-full object-contain"
        />
      )}

      {loading && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/45">
          <LoaderCircle className="animate-spin text-[#36d6eb]" size={38} />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/90 p-6 text-center">
          <div>
            <AlertCircle className="mx-auto text-red-400" size={34} />
            <p className="mt-3 text-sm text-zinc-300">{error}</p>
          </div>
        </div>
      )}

      {!selectedExternal && (
        <>
          <div
            className={`absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 to-transparent px-5 py-4 transition-opacity ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <p className="truncate text-sm font-semibold text-white">{title}</p>
          </div>
          <button
            type="button"
            onClick={() => void togglePlay()}
            className={`absolute inset-0 z-10 m-auto grid h-16 w-16 place-items-center rounded-full bg-black/55 text-white backdrop-blur transition ${
              controlsVisible && !playing
                ? 'scale-100 opacity-100'
                : 'pointer-events-none scale-90 opacity-0'
            }`}
            aria-label={playing ? 'Pause' : 'Lecture'}
          >
            {playing ? <Pause size={30} /> : <Play size={30} fill="currentColor" />}
          </button>
          <div
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/80 to-transparent px-4 pb-4 pt-14 transition-opacity ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <div className="relative mb-3">
              <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/25">
                <div
                  className="h-full rounded-full bg-white/35"
                  style={{ width: `${bufferedPercent}%` }}
                />
              </div>
              <div
                className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[#36d6eb]"
                style={{ width: `${progress}%` }}
              />
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.1}
                value={currentTime}
                onChange={(event) => {
                  const video = videoRef.current
                  if (!video) return
                  video.currentTime = Number(event.target.value)
                  setCurrentTime(video.currentTime)
                }}
                className="relative h-5 w-full cursor-pointer appearance-none bg-transparent accent-[#36d6eb]"
                aria-label="Position de lecture"
              />
            </div>
            <div className="flex items-center gap-2 text-white">
              <button type="button" onClick={() => void togglePlay()} aria-label={playing ? 'Pause' : 'Lecture'}>
                {playing ? <Pause size={22} /> : <Play size={22} fill="currentColor" />}
              </button>
              <button type="button" onClick={() => skip(-10)} aria-label="Reculer de 10 secondes">
                <RotateCcw size={22} />
              </button>
              <button type="button" onClick={() => skip(10)} aria-label="Avancer de 10 secondes">
                <RotateCw size={22} />
              </button>
              <button type="button" onClick={toggleMute} aria-label={muted ? 'Réactiver le son' : 'Couper le son'}>
                {muted || volume === 0 ? <VolumeX size={22} /> : <Volume2 size={22} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                className="hidden w-20 accent-[#36d6eb] sm:block"
                aria-label="Volume"
              />
              <span className="ml-1 text-xs tabular-nums text-zinc-300">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
              <div className="ml-auto flex items-center gap-2">
                {captionTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCaptionMenuOpen((open) => !open)}
                    aria-label="Sous-titres"
                  >
                    <Captions size={22} />
                  </button>
                )}
                {levels.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setQualityMenuOpen((open) => !open)}
                    aria-label="Qualité"
                  >
                    <Settings size={22} />
                  </button>
                )}
                {airPlayAvailable && (
                  <button
                    type="button"
                    onClick={startAirPlay}
                    aria-label="AirPlay"
                    title="AirPlay"
                  >
                    <Airplay size={22} />
                  </button>
                )}
                {(castAvailable || castSdkReady) && (
                  <button
                    type="button"
                    onClick={startCast}
                    aria-label={castConnected ? 'Cast connecté' : 'Caster la vidéo'}
                    title={castConnected ? 'Cast connecté' : 'Caster la vidéo'}
                    className={castConnected ? 'text-[#36d6eb]' : ''}
                  >
                    <Cast size={22} />
                  </button>
                )}
                <button type="button" onClick={() => void toggleFullscreen()} aria-label="Plein écran">
                  {fullscreen ? <Minimize size={22} /> : <Expand size={22} />}
                </button>
              </div>
            </div>
            {qualityMenuOpen && (
              <div className="absolute bottom-16 right-14 rounded-lg border border-white/10 bg-black/95 p-2 text-xs text-white">
                <button type="button" onClick={() => selectQuality(-1)} className={`block w-full rounded px-3 py-2 text-left hover:bg-white/10 ${qualityIndex === -1 ? 'bg-white/10 text-[#36d6eb]' : ''}`}>
                  Automatique
                </button>
                {levels.map((level, index) => (
                  <button key={index} type="button" onClick={() => selectQuality(index)} className={`block w-full rounded px-3 py-2 text-left hover:bg-white/10 ${qualityIndex === index ? 'bg-white/10 text-[#36d6eb]' : ''}`}>
                    {level.height ? `${level.height}p` : `Niveau ${index + 1}`}
                  </button>
                ))}
              </div>
            )}
            {captionMenuOpen && (
              <div className="absolute bottom-16 right-20 rounded-lg border border-white/10 bg-black/95 p-2 text-xs text-white">
                <button type="button" onClick={() => selectCaption(-1)} className={`block w-full rounded px-3 py-2 text-left hover:bg-white/10 ${captionIndex === -1 ? 'bg-white/10 text-[#36d6eb]' : ''}`}>
                  Désactivés
                </button>
                {captionTracks.map((track) => (
                  <button key={track.id} type="button" onClick={() => selectCaption(track.id)} className={`block w-full rounded px-3 py-2 text-left hover:bg-white/10 ${captionIndex === track.id ? 'bg-white/10 text-[#36d6eb]' : ''}`}>
                    {track.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {(sources.length > 0 || externalSources.length > 0) && (
        <div className={`absolute right-3 top-3 z-40 transition-opacity ${controlsVisible || selectedExternal ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
          <button
            type="button"
            onClick={() => setSourceMenuOpen((open) => !open)}
            className="flex items-center gap-2 rounded-md border border-white/15 bg-black/75 px-3 py-2 text-xs font-semibold text-white backdrop-blur"
          >
            Sources <ChevronDown size={14} />
          </button>
          {sourceMenuOpen && (
            <div className="mt-2 rounded-lg border border-white/10 bg-black/95 p-2 text-xs text-white">
              {sources.map((source, index) => (
                <button
                  key={source.id || source.url}
                  type="button"
                  onClick={() => {
                    setSelectedSource('hls')
                    setSourceIndex(index)
                    setSourceMenuOpen(false)
                  }}
                  className="block w-full rounded px-3 py-2 text-left hover:bg-white/10"
                >
                  HLS · {source.label || `Source ${index + 1}`}
                </button>
              ))}
              {hlsUnavailable && externalSources.map((source) => (
                <button
                  key={source.id}
                  type="button"
                  onClick={() => selectSource(source.id)}
                  className="block w-full rounded px-3 py-2 text-left hover:bg-white/10"
                >
                  {source.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
