import { getAdminSupabase, AdminAuthError } from '../lib/admin-auth.js';
import { parseImportWorkbook } from '../lib/import-workbooks.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST to validate an import workbook.' });
  try {
    await getAdminSupabase(req);
    const { fileName, fileBase64, importType } = req.body || {};
    const name = String(fileName || '').trim();
    if (!name.toLowerCase().endsWith('.xlsx')) return res.status(400).json({ error: 'Choose an Excel Workbook (.xlsx) file. Save other formats as .xlsx and try again.' });
    if (typeof fileBase64 !== 'string' || !fileBase64) return res.status(400).json({ error: 'The file could not be read. Select it again and retry.' });
    const buffer = Buffer.from(fileBase64, 'base64');
    if (!buffer.length || buffer.length > 3 * 1024 * 1024) return res.status(413).json({ error: 'The workbook must be smaller than 3 MB. Remove unused sheets or images, then save a smaller .xlsx file and retry.' });
    const parsed = await parseImportWorkbook({ buffer, importType, sourceFile: name.slice(0, 180) });
    if (Buffer.byteLength(JSON.stringify(parsed.rows)) > 3.5 * 1024 * 1024) return res.status(413).json({ error: 'The workbook expands to too much row data for one import. Split it into smaller Excel files and import each one separately.' });
    return res.status(200).json({ worksheetName: parsed.worksheetName, rows: parsed.rows });
  } catch (error) {
    if (error instanceof AdminAuthError) return res.status(error.status).json({ error: error.message });
    const details = Array.isArray(error.details) ? error.details : undefined;
    return res.status(details ? 422 : 400).json({ error: error.message || 'The workbook could not be validated.', details });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '4.2mb' } } };
