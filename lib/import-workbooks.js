import { unzipSync } from 'fflate';

const MAX_ROWS = 10000;
const MAX_EXPANDED_BYTES = 24 * 1024 * 1024;
const clean = value => String(value ?? '').trim();
const keyOf = value => clean(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const decodeXml = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
  if (entity[0] === '#') return String.fromCodePoint(entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity.toLowerCase()];
});
const xmlString = value => decodeXml(value.replace(/<[^>]+>/g, ''));
const xmlAttr = (attrs, name) => attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] || '';

function zipEntryPaths(buffer) {
  let eocd = -1;
  const minimum = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minimum; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('The file is not a valid .xlsx workbook. Save it again as Excel Workbook (.xlsx) and retry.');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const names = new Set();
  let expandedBytes = 0;
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('The workbook has an invalid ZIP directory. Save it again as .xlsx and retry.');
    const compressed = buffer.readUInt32LE(offset + 20);
    const expanded = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength).replaceAll('\\', '/');
    if (expanded === 0xffffffff || compressed === 0xffffffff) throw new Error('This workbook uses ZIP64 and is not supported. Save it again as a standard .xlsx file.');
    if (name.startsWith('/') || name.split('/').includes('..')) throw new Error('The workbook contains an unsafe file path and cannot be imported. Save a fresh .xlsx copy.');
    expandedBytes += expanded;
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('The expanded workbook is too large to import safely. Remove unused sheets, then save and import a smaller .xlsx file.');
    names.add(name);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

function columnNumber(cellRef) {
  const letters = cellRef.match(/^[A-Z]+/i)?.[0]?.toUpperCase() || '';
  let number = 0;
  for (const letter of letters) number = number * 26 + letter.charCodeAt(0) - 64;
  return number;
}

function readSharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(match =>
    [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(part => xmlString(part[1])).join('')
  );
}

function parseSheet(xml, sharedStrings) {
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number(xmlAttr(rowMatch[1], 'r')) || rows.length + 1;
    const values = [];
    for (const cellMatch of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = xmlAttr(cellMatch[1], 'r');
      const type = xmlAttr(cellMatch[1], 't');
      const index = columnNumber(ref);
      if (!index) continue;
      const contents = cellMatch[2] || '';
      if (/<f(?:\s|>)/.test(contents)) throw new Error(`Formula cells are not supported (cell ${ref}). Replace formulas with their displayed values and retry.`);
      let value = '';
      if (type === 's') {
        const sharedIndex = Number(contents.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]);
        value = sharedStrings[sharedIndex] ?? '';
      } else if (type === 'inlineStr') {
        value = [...contents.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(part => xmlString(part[1])).join('');
      } else {
        const raw = contents.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] || '';
        value = type === 'str' || type === 'e' ? xmlString(raw) : raw === '' ? '' : Number(raw);
        if (type === 'b') value = raw === '1';
      }
      values[index] = value;
    }
    rows.push({ rowNumber, values });
  }
  return rows;
}

function readDate(value) {
  if (typeof value === 'number' && value > 0) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
  }
  const text = clean(value);
  if (!text) return null;
  const match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (match) {
    const [, day, month, year] = match;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    if (date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)) return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return null;
  }
  const parsed = new Date(text);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : null;
}

function parseNumber(value, label, rowNumber, errors, { required = false, integer = false } = {}) {
  const text = clean(value).replace(/[₹,$\s]/g, '');
  if (!text && !required) return null;
  const number = Number(text);
  if (!text || !Number.isFinite(number) || number < 0 || (integer && !Number.isInteger(number))) {
    errors.push({ row: rowNumber, reason: `${label} must be ${integer ? 'a non-negative whole number' : 'a non-negative number'}.` });
    return null;
  }
  return number;
}

function parseJsonArray(value, label, rowNumber, errors) {
  const text = clean(value);
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('not an array');
    return parsed;
  } catch {
    errors.push({ row: rowNumber, reason: `${label} must contain valid JSON in an array, or be left blank.` });
    return [];
  }
}

function parseBoolean(value, label, rowNumber, errors) {
  const text = clean(value).toLowerCase();
  if (!text) return false;
  if (['true', 'yes', '1'].includes(text)) return true;
  if (['false', 'no', '0'].includes(text)) return false;
  errors.push({ row: rowNumber, reason: `${label} must be Yes/No or True/False.` });
  return false;
}

export async function parseImportWorkbook({ buffer, importType, sourceFile }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('The selected file is empty or unreadable.');
  if (importType !== 'products' && importType !== 'series') throw new Error('Choose a Products or Series import.');
  let archive;
  try {
    const paths = zipEntryPaths(buffer);
    archive = unzipSync(new Uint8Array(buffer), { filter: file => paths.has(file.name) && /^(xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml))$/.test(file.name) });
  } catch (error) {
    if (error.message) throw error;
    throw new Error('The .xlsx workbook could not be opened. Save it again as Excel Workbook (.xlsx) and retry.');
  }
  const decoder = new TextDecoder('utf-8');
  const read = path => archive[path] ? decoder.decode(archive[path]) : '';
  const workbookXml = read('xl/workbook.xml');
  const relsXml = read('xl/_rels/workbook.xml.rels');
  const sheet = workbookXml.match(/<sheet\b([^>]*)\/?\s*>/);
  if (!sheet) throw new Error('The workbook does not contain a worksheet. Add a worksheet with column headings in row 1.');
  const sheetName = decodeXml(xmlAttr(sheet[1], 'name')) || 'Sheet1';
  const relationshipId = xmlAttr(sheet[1], 'r:id');
  const relation = [...relsXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].find(match => xmlAttr(match[1], 'Id') === relationshipId);
  const target = relation ? decodeXml(xmlAttr(relation[1], 'Target')) : '';
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const worksheetXml = read(sheetPath);
  if (!worksheetXml) throw new Error('The first worksheet could not be read. Save the workbook again as .xlsx and retry.');
  const worksheetRows = parseSheet(worksheetXml, readSharedStrings(read('xl/sharedStrings.xml')));
  if (worksheetRows.length > MAX_ROWS + 1) throw new Error(`The worksheet has more than ${MAX_ROWS.toLocaleString()} data rows. Split the workbook into smaller files and import them separately.`);

  const headerRow = worksheetRows.find(row => row.rowNumber === 1);
  const headers = new Map((headerRow?.values || []).map((value, index) => [keyOf(value), index]).filter(([key, index]) => key && index > 0));
  const column = aliases => aliases.map(alias => headers.get(keyOf(alias))).find(index => index > 0) || 0;
  const get = (row, aliases) => column(aliases) ? row.values[column(aliases)] ?? '' : '';
  const required = importType === 'series'
    ? [['Title', ['Title']], ['Catalogue Id', ['Catalogue Id', 'Catalogue ID', 'Catalogue Number', 'Product Code']], ['Status', ['Status']], ['Order Date', ['Order Date']]]
    : [['Title', ['Title', 'Product Name', 'Name']], ['Catalogue Id', ['Catalogue Id', 'Catalogue ID', 'Catalogue Number', 'Product Code']], ['Condition Type', ['Condition Type']], ['Product Type', ['Product Type', 'Format']], ['Selling Price', ['Selling Price', 'Selling Price (INR)', 'Price']], ['Quantity Available', ['Quantity Available', 'Stock Quantity', 'Available Quantity']]];
  const missing = required.filter(([, aliases]) => !column(aliases)).map(([label]) => label);
  if (missing.length) throw new Error(`Missing required column${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}. Add these headings to row 1 and try again.`);

  const rows = [];
  const errors = [];
  const seenCodes = new Set();
  for (const row of worksheetRows) {
    if (row.rowNumber === 1 || !row.values.some(value => clean(value))) continue;
    const title = clean(get(row, ['Title', 'Product Name', 'Name']));
    const catalogueId = clean(get(row, ['Catalogue Id', 'Catalogue ID', 'Catalogue Number', 'Product Code']));
    if (!title) errors.push({ row: row.rowNumber, reason: 'Title is required.' });
    if (!catalogueId) errors.push({ row: row.rowNumber, reason: 'Catalogue Id is required so this row can be identified safely on future imports.' });
    const normalizedCode = catalogueId.toLowerCase();
    if (importType !== 'series' && catalogueId && seenCodes.has(normalizedCode)) errors.push({ row: row.rowNumber, reason: `Catalogue Id “${catalogueId}” appears more than once in this file.` });
    if (catalogueId) seenCodes.add(normalizedCode);

    if (importType === 'series') {
      const status = clean(get(row, ['Status'])).toLowerCase();
      if (!['sold', 'unsold'].includes(status)) errors.push({ row: row.rowNumber, reason: 'Status must be “sold” or “unsold”.' });
      const rawDate = get(row, ['Order Date']);
      const orderDate = readDate(rawDate);
      if (clean(rawDate) && !orderDate) errors.push({ row: row.rowNumber, reason: 'Order Date is not a valid date. Use DD-MM-YYYY or an Excel date.' });
      rows.push({ rowNumber: row.rowNumber, title, catalogue_id: catalogueId, billing_id: clean(get(row, ['Billing Id', 'Billing ID'])) || null, order_date: orderDate, status, sale_status: clean(get(row, ['Sale Status'])) || null, source_file: clean(sourceFile).slice(0, 180) });
      continue;
    }

    const conditionType = clean(get(row, ['Condition Type']));
    if (!['new', 'preowned'].includes(conditionType.toLowerCase())) errors.push({ row: row.rowNumber, reason: 'Condition Type must be “New” or “Preowned”.' });
    const format = clean(get(row, ['Product Type', 'Format']));
    const allowedFormats = ['Vinyl Record', 'Cassette', 'CD', 'Liquid', 'Other'];
    const normalizedFormat = allowedFormats.find(value => value.toLowerCase() === format.toLowerCase());
    if (!normalizedFormat) errors.push({ row: row.rowNumber, reason: `Product Type must be one of: ${allowedFormats.join(', ')}.` });
    const rawStatus = clean(get(row, ['Status', 'Product Status'])).toLowerCase();
    const allowedStatuses = ['active', 'inactive', 'draft', 'archived'];
    if (rawStatus && !allowedStatuses.includes(rawStatus)) errors.push({ row: row.rowNumber, reason: `Status must be one of: ${allowedStatuses.join(', ')}.` });
    const price = parseNumber(get(row, ['Selling Price', 'Selling Price (INR)', 'Price']), 'Selling Price', row.rowNumber, errors, { required: true });
    const stock = parseNumber(get(row, ['Quantity Available', 'Stock Quantity', 'Available Quantity']), 'Quantity Available', row.rowNumber, errors, { required: true, integer: true });
    const mrp = parseNumber(get(row, ['MRP', 'MRP (INR)', 'Compare at Price']), 'MRP', row.rowNumber, errors);
    const maxQuantity = parseNumber(get(row, ['Max Quantity']), 'Max Quantity', row.rowNumber, errors, { integer: true });
    const year = parseNumber(get(row, ['Year', 'Release Year']), 'Year', row.rowNumber, errors, { integer: true });
    const mediaCount = parseNumber(get(row, ['Media Count']), 'Media Count', row.rowNumber, errors, { integer: true });
    if (year !== null && (year < 1800 || year > 2200)) errors.push({ row: row.rowNumber, reason: 'Year must be between 1800 and 2200.' });
    const list = aliases => clean(get(row, aliases)).split(/[,;|]/).map(item => item.trim()).filter(Boolean);
    const productDetails = parseJsonArray(get(row, ['Product Details']), 'Product Details', row.rowNumber, errors);
    const media = parseJsonArray(get(row, ['Media']), 'Media', row.rowNumber, errors);
    rows.push({
      rowNumber: row.rowNumber, title, product_code: catalogueId, condition_type: conditionType.toLowerCase() === 'new' ? 'New' : 'Preowned', format: normalizedFormat,
      status: rawStatus || 'active',
      price, stock_quantity: stock, compare_at_price: mrp, max_quantity: maxQuantity ?? 0, release_year: year, media_count: mediaCount ?? media.length,
      category: clean(get(row, ['Category'])) || null, series_code: clean(get(row, ['Series ID', 'Series Code'])) || null,
      condition_of_cover: clean(get(row, ['Condition of Cover'])) || null, condition_of_record: clean(get(row, ['Condition of Record'])) || null,
      description: clean(get(row, ['Description'])) || null, record_label: clean(get(row, ['Label', 'Record Label'])) || null,
      country: clean(get(row, ['Country'])) || null, language: clean(get(row, ['Language'])) || null,
      product_tag: clean(get(row, ['Product Tag', 'Tag'])) || null, cover_image_url: clean(get(row, ['Cover Image URL', 'Image URL'])) || null,
      artists: list(['Artists', 'Artist']), lyricists: list(['Lyricists']), music_directors: list(['Music Directors']),
      free_courier_charge: parseBoolean(get(row, ['Free Courier Charge']), 'Free Courier Charge', row.rowNumber, errors),
      is_featured: parseBoolean(get(row, ['Featured', 'Is Featured']), 'Featured', row.rowNumber, errors),
      product_details: productDetails, media
    });
  }

  if (!rows.length) throw new Error('No data rows were found. Put field names in row 1 and records below them.');
  if (errors.length) {
    const preview = errors.slice(0, 25);
    const suffix = errors.length > preview.length ? ` Plus ${errors.length - preview.length} more row issues.` : '';
    const error = new Error(`Found ${errors.length} issue${errors.length === 1 ? '' : 's'} in the workbook. No records were imported. ${preview.map(item => `Row ${item.row}: ${item.reason}`).join(' ')}${suffix}`);
    error.details = preview;
    throw error;
  }
  return { worksheetName: sheetName, rows };
}
