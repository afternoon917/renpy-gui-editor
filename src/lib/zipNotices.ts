import type { ZipExportResult } from "./types";

/** Optional details the ZIP export may report on top of the basic result */
type ZipResultDetails = ZipExportResult & {
  warnings?: string[] | null;
  sensitive_files?: string[] | null;
  unverified?: boolean | null;
  skipped_files?: string[] | null;
};

const MAX_LISTED = 5;

function listFiles(files: string[]): string {
  const more = files.length > MAX_LISTED ? ` 외 ${files.length - MAX_LISTED}개` : "";
  return `${files.slice(0, MAX_LISTED).join(", ")}${more}`;
}

/** True when the app could not confirm that the file reached the device storage */
export function isZipUnverified(result: ZipResultDetails): boolean {
  return Boolean(result.unverified);
}

/** Korean notices to show next to a finished ZIP export; empty when there is nothing to say */
export function zipNotices(result: ZipResultDetails): string[] {
  const notices: string[] = [];
  if (isZipUnverified(result)) {
    notices.push("파일이 실제로 저장되었는지 앱에서 확인하지 못했습니다. 다운로드 폴더에서 ZIP 파일을 직접 확인해 주세요.");
  }
  const warnings = result.warnings ?? [];
  const sensitive = result.sensitive_files ?? [];
  // The backend's warnings already describe the sensitive files.
  if (sensitive.length > 0 && warnings.length === 0) {
    notices.push(`키·비밀번호로 보이는 파일이 있습니다. 다른 사람에게 보내기 전에 확인하세요: ${listFiles(sensitive)}`);
  }
  const skipped = result.skipped_files ?? [];
  if (skipped.length > 0) {
    notices.push(`읽지 못해 ZIP에 넣지 못한 파일이 있습니다: ${listFiles(skipped)}`);
  }
  return [...notices, ...warnings];
}
