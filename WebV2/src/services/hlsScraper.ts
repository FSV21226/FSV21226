import { extractVideoLink, loadHlsSources } from './api'
import { API_BASE_URL } from './config'
import type { HlsSource } from '../types'

type ExtractorWindow = Window & {
  PROXIES_EMBED_API?: string
  movixExtractM3u8?: (
    type: string | null,
    url: string,
  ) => Promise<{ m3u8Url?: string; videoLink?: string } | null>
}

type FindPremiumHlsSourcesParams = {
  title: string
  tmdbId?: number
  season?: number
  episode?: number
  candidates?: string[]
}

let lastDiagnostic: string | null = null

function isVidzyUrl(url: string) {
  try {
    const hostname = new URL(url).hostname.toLowerCase()
    return hostname === 'vidzy.org' || hostname === 'www.vidzy.org'
  } catch {
    return false
  }
}

function getProxyApi() {
  const win = window as ExtractorWindow
  return win.PROXIES_EMBED_API || API_BASE_URL
}

async function tryExtension(type: string | null, url: string) {
  const extractor = (window as ExtractorWindow).movixExtractM3u8
  if (!extractor) return null
  try {
    const result = await extractor(type, url)
    return result?.m3u8Url || result?.videoLink || null
  } catch {
    return null
  }
}

async function callProxyGeneric(targetUrl: string) {
  if (isVidzyUrl(targetUrl)) return null
  try {
    const response = await fetch(
      `${getProxyApi()}/api/extract-generic?url=${encodeURIComponent(targetUrl)}`,
    )
    if (!response.ok) return null
    const data = await response.json()
    return data?.success && data?.m3u8Url ? data.m3u8Url : null
  } catch {
    return null
  }
}

function detectExtractorType(url: string) {
  const value = url.toLowerCase()
  if (value.includes('vidmoly') || value.includes('ansembed')) return 'vidmoly'
  if (value.includes('fsvid')) return 'fsvid'
  if (value.includes('uqload')) return 'uqload'
  if (value.includes('voe')) return 'voe'
  if (value.includes('dood')) return 'doodstream'
  return null
}

export async function extractFromPageUrl(pageUrl: string) {
  if (!pageUrl || isVidzyUrl(pageUrl)) return null
  const extensionResult = await tryExtension(null, pageUrl)
  if (extensionResult) return extensionResult
  return callProxyGeneric(pageUrl)
}

export async function searchAndExtract(query: string) {
  if (!query) return null
  try {
    const result = await extractVideoLink(query)
    return result.success && result.videoLink ? result.videoLink : null
  } catch {
    return null
  }
}

export async function findPremiumHlsSources({
  title,
  tmdbId,
  season,
  episode,
  candidates = [],
}: FindPremiumHlsSourcesParams): Promise<HlsSource[]> {
  if (!title) return []
  let directSources: HlsSource[] = []
  try {
    const response = await loadHlsSources({
      title,
      tmdbId,
      season,
      episode,
    })
    lastDiagnostic = response.diagnostic || 'available'
    directSources = (response.sources || [])
      .filter(
        (source) =>
          source?.type === 'hls' && typeof source.url === 'string',
      )
      .map((source) => ({
        ...source,
        url:
          source.url.startsWith('/api/')
            ? `${API_BASE_URL}${source.url}`
            : source.url,
      }))
    if (directSources.length) return directSources.slice(0, 3)
  } catch {
    lastDiagnostic = 'network_error'
  }

  try {
    const urlsToResolve = candidates.filter(
      (url, index, all) =>
        typeof url === 'string' &&
        !isVidzyUrl(url) &&
        all.indexOf(url) === index,
    )
    const locallyResolved: Array<HlsSource | null> = await Promise.all(
      urlsToResolve.map(async (url, index) => {
        const resolvedUrl =
          (await tryExtension(detectExtractorType(url), url)) ||
          (await callProxyGeneric(url))
        if (!resolvedUrl) return null
        return {
          id: `local-${index}`,
          label: `Nexus HLS ${index + 1}`,
          url: resolvedUrl,
          type: 'hls',
        } as HlsSource
      }),
    )
    const allSources: HlsSource[] = [
      ...directSources,
      ...locallyResolved.filter((source) => source !== null),
    ]
    const resolvedSources = allSources
      .filter(
        (source, index) =>
          allSources.findIndex((candidate) => candidate.url === source.url) === index,
      )
      .slice(0, 3)
    if (resolvedSources.length) return resolvedSources

    const extracted = await searchAndExtract(
      season && episode ? `${title} S${season}E${episode}` : title,
    )
    if (extracted && /\.m3u8(?:[?#]|$)/i.test(extracted)) {
      return [
        {
          id: 'search-extracted',
          label: 'Source HLS',
          url: extracted,
          type: 'hls',
        },
      ]
    }
    return []
  } catch {
    lastDiagnostic = 'network_error'
    return []
  }
}

export function getPremiumHlsDiagnostic() {
  return lastDiagnostic
}
