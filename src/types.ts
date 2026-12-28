export interface User {
  id: number;
  uid?: string;
  email?: string;
  username: string;
  isAdmin: boolean;
  created: number;
  provider?: 'local' | 'firebase';
}

export interface ExpiryChoice {
  value: number;
  label: string;
}

export interface SiteConfig {
  maxDirectFileMb: number;
  maxTorrentUploadMb: number;
  defaultExpiryDays: number;
  requireApproval: boolean;
  hideAfterReports: number;
  contactEmail: string;
  legalJurisdiction: string;
  categories: string[];
  expiryChoices: ExpiryChoice[];
  hasAdmin: boolean;
  envAdminPasscodeSet: boolean;
  accountsAvailable?: boolean;
}

export interface TorrentSummary {
  kind: 'torrent';
  id: number;
  name: string;
  infohash: string;
  size: number;
  category: string;
  description: string;
  created: number;
  downloads: number;
  seeders: number | null;
  leechers: number | null;
  scraped: number | null;
  approved: boolean;
  reports: number;
  magnet: string;
  status?: string;
  username?: string;
}

export interface FileSummary {
  kind: 'file';
  id: number;
  token?: string;
  slug: string;
  name: string;
  mimeType: string;
  size: number;
  sha256: string;
  category: string;
  description: string;
  visibility: 'public' | 'private';
  recipient: string;
  expires: number | null;
  created: number;
  downloads: number;
  approved: boolean;
  reports: number;
  status?: string;
  username?: string;
}

export type SearchItem = TorrentSummary | FileSummary;

export interface WebSearchItem {
  kind: 'web';
  identifier: string;
  title: string;
  category: string;
  mediatype: string;
  size: number;
  downloads: number;
  publicdate: string;
  description: string;
  hasTorrent?: boolean;
}

export interface AudioTrackItem {
  kind: 'audio';
  id: string;
  title: string;
  artist: string;
  genre: string;
  duration: number;
  playCount: number;
  downloadable: boolean;
  streamUrl: string;
  downloadUrl: string;
  sourceUrl: string;
}

export interface WebSearchResponse {
  items: WebSearchItem[];
  audioTracks?: AudioTrackItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface WebItemDetail extends WebSearchItem {
  infohash: string | null;
  magnet: string | null;
  trackers: string[];
  torrentFiles: Array<[string, number]>;
  directFiles: Array<{
    name: string;
    size: number;
    format: string;
    downloadUrl: string;
  }>;
  seeders: number | null;
  leechers: number | null;
  sourceUrl: string;
  torrentDownloadUrl: string;
}

export interface ItemsResponse {
  items: SearchItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  stats: {
    torrentsCount: number;
    filesCount: number;
    totalDownloads: number;
  };
  topSeeded: TorrentSummary[];
  recentSearches: string[];
}

export interface TorrentDetail extends TorrentSummary {
  username: string;
  files: Array<[string, number]>;
  trackers: string[];
  visible: boolean;
  canManage: boolean;
}

export interface FileDetail extends FileSummary {
  username: string;
  expired: boolean;
  visible: boolean;
  canManage: boolean;
}

export interface HistoryPayload {
  searches: Array<{ id: number; term: string; created: number }>;
  downloads: Array<{
    id: number;
    created: number;
    torrent_id: number | null;
    file_id: number | null;
    torrent_name: string | null;
    torrent_category: string | null;
    torrent_size: number | null;
    file_name: string | null;
    file_category: string | null;
    file_size: number | null;
  }>;
}

export interface TakedownNotice {
  id: number;
  torrent_id: number | null;
  file_id: number | null;
  reference: string;
  name: string;
  email: string;
  statement: string;
  created: number;
  status: 'open' | 'handled';
}

export interface AdminOverview {
  pendingTorrents: TorrentSummary[];
  pendingFiles: FileSummary[];
  reportedTorrents: TorrentSummary[];
  reportedFiles: FileSummary[];
  takedowns: TakedownNotice[];
  storage: {
    torrentFiles: number;
    sharedFiles: number;
    dbBytes: number;
  };
}
