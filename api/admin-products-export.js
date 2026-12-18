import { zipSync } from 'fflate';
import { getAdminSupabase, AdminAuthError } from '../lib/admin-auth.js';

const columns = [
  ['Product ID', row => row.admin_product_number],
  ['Catalogue Id', row => row.product_code],
  ['Series ID', row => row.catalog_series?.code],
  ['Serial Number', row => row.serial_number],
  ['Title', row => row.title],
  ['Status', row => row.status],
  ['Condition Type', row => row.condition_type],
  ['Product Type', row => row.format],
  ['Category', row => row.categories?.name],
  ['Selling Price', row => row.price],
  ['MRP', row => row.compare_at_price],
  ['Quantity Available', row => row.stock_quantity],
  ['Sold Quantity', row => row.sold_quantity],
  ['Max Quantity', row => row.max_quantity],
  ['Condition of Cover', row => row.condition_of_cover],
  ['Condition of Record', row => row.condition_of_record],
  ['Artists', row => listValue(row.artists, row.artist)],
  ['Lyricists', row => listValue(row.lyricists)],
  ['Music Directors', row => listValue(row.music_directors)],
  ['Label', row => row.record_label],
  ['Year', row => row.release_year],
  ['Country', row => row.country],
  ['Language', row => row.language],
  ['Product Tag', row => row.product_tag],
  ['Description', row => row.description],
  ['Cover Image URL', row => row.cover_image_url],
  ['Free Courier Charge', row => row.free_courier_charge],
  ['Featured', row => row.is_featured],
  ['Product Details', row => row.product_details],
  ['Media Count', row => row.media_count],
  ['Media', row => row.media]
];

function listValue(value, fallback) {
  const names = Array.isArray(value) ? value : fallback ? [fallback] : [];
  return names.join(', ');
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function cellXml(value, reference) {
  if (value === null || value === undefined || value === '') return `<c r="${reference}"/>`;
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${reference}"><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
}

function columnName(index) {
  let name = '';
  for (let number = index; number > 0; number = Math.floor((number - 1) / 26)) name = String.fromCharCode(65 + ((number - 1) % 26)) + name;
  return name;
}

export function makeWorkbook(rows) {
  const data = [columns.map(([label]) => label), ...rows.map(row => columns.map(([, getter]) => getter(row)))];
  const worksheetRows = data.map((values, rowIndex) => `<row r="${rowIndex + 1}">${values.map((value, columnIndex) => cellXml(value, `${columnName(columnIndex + 1)}${rowIndex + 1}`)).join('')}</row>`).join('');
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${worksheetRows}</sheetData></worksheet>`;
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Products" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
  const files = {
    '[Content_Types].xml': new TextEncoder().encode(contentTypes),
    '_rels/.rels': new TextEncoder().encode(rootRels),
    'xl/workbook.xml': new TextEncoder().encode(workbook),
    'xl/_rels/workbook.xml.rels': new TextEncoder().encode(workbookRels),
    'xl/worksheets/sheet1.xml': new TextEncoder().encode(worksheet)
  };
  return zipSync(files, { level: 6 });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST to export Products.' });
  try {
    const { supabase } = await getAdminSupabase(req);
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase.from('products')
        .select('admin_product_number,product_code,catalog_series(code),serial_number,title,status,condition_type,format,categories(name),price,compare_at_price,stock_quantity,sold_quantity,max_quantity,condition_of_cover,condition_of_record,artists,artist,lyricists,music_directors,record_label,release_year,country,language,product_tag,description,cover_image_url,free_courier_charge,is_featured,product_details,media_count,media,created_at')
        .order('created_at', { ascending: true })
        .range(offset, offset + 499);
      if (error) throw new Error(`Products could not be loaded for export: ${error.message}`);
      rows.push(...(data || []));
      if (!data || data.length < 500) break;
    }
    const needle = String(req.body?.search || '').trim().toLowerCase();
    const filtered = needle ? rows.filter(row => `${row.title || ''} ${row.artist || ''} ${row.categories?.name || ''}`.toLowerCase().includes(needle)) : rows;
    const workbookBytes = makeWorkbook(filtered);
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Pancham-Products-${date}.xlsx"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(Buffer.from(workbookBytes));
  } catch (error) {
    if (error instanceof AdminAuthError) return res.status(error.status).json({ error: error.message });
    return res.status(500).json({ error: error.message || 'Products could not be exported. Check your connection and try again.' });
  }
}
