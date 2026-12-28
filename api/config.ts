import type { IncomingMessage, ServerResponse } from 'node:http';

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      maxDirectFileMb: 100,
      maxTorrentUploadMb: 5,
      defaultExpiryDays: 30,
      requireApproval: true,
      hideAfterReports: 3,
      contactEmail: '',
      legalJurisdiction: '',
      categories: [
        'Software',
        'Linux/OS',
        'Documents/Books (public domain)',
        'Audio (CC)',
        'Video (CC)',
        'Images',
        'Games (open source)',
        'Archives/Datasets',
        'Other',
      ],
      expiryChoices: [
        { value: 0, label: 'Never' },
        { value: 1, label: '1 day' },
        { value: 7, label: '7 days' },
        { value: 30, label: '30 days' },
        { value: 90, label: '90 days' },
      ],
      hasAdmin: false,
      envAdminPasscodeSet: false,
      accountsAvailable: false,
    })
  );
}
