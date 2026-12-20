/** A download as the public site and the calendar entries show it. */
export interface PublicDownload {
  id: string;
  fileName: string;
  size: number;
  mimeType: string;
  hasPreview: boolean;
  category: string;
  createdAt: string;
  lastModifiedAt: string;
}
