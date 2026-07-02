const express = require('express');
const fs = require('fs');
const csv = require('csv-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'raw-data');

// array to hold all data rows
let rawData = [];

// clean row fields and safely compute dimensions
function cleanRecord(row, fileName) {
  const d = new Date(row['Event timestamp']);
  const isValidDate = !isNaN(d.getTime());

  return {
    source_file: fileName,
    browser_name: row['Browser name'] || 'Unknown',
    browser_version: row['Browser version'] || 'Unknown',
    browser_major: Number(row['Browser version major']) || 0,
    os: row['Operating System'] || 'Unknown',
    os_version: row['Operating System version'] || 'Unknown',
    device: row['Device'] || 'Desktop/Unknown',
    timestamp: isValidDate ? d.getTime() : 0,
    year: isValidDate ? d.getFullYear() : null,
    month: isValidDate ? d.getMonth() + 1 : null,
    day: isValidDate ? d.getDate() : null
  };
}

// read individual CSV files using streams
function readCSVFile(filePath, fileName) {
  return new Promise((resolve, reject) => {
    let rowCount = 0;
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (data) => {
        rawData.push(cleanRecord(data, fileName));
        rowCount++;
      })
      .on('end', () => {
        console.log(`  -> Loaded ${rowCount.toLocaleString()} records from "${fileName}"`);
        resolve();
      })
      .on('error', reject);
  });
}

// main loader function
async function loadAllData() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
  }

  console.log(`Scanning "${DATA_DIR}" for CSV files...`);
  const files = fs.readdirSync(DATA_DIR).filter(file => file.toLowerCase().endsWith('.csv'));

  if (files.length === 0) {
    console.warn(`⚠️ No CSV files found in "${DATA_DIR}".`);
  }

  for (const file of files) {
    await readCSVFile(path.join(DATA_DIR, file), file);
  }

  console.log(`\n🚀 Success! Array loaded with ${rawData.length.toLocaleString()} records.`);
}
app.use('/js/chart', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));

app.use(express.static('public'));

// metadata API endpoint
app.get('/api/metadata', (req, res) => {
  const uniqueBrowsers = [...new Set(rawData.map(r => r.browser_name))].filter(b => b && b !== 'Unknown');
  const uniqueOS = [...new Set(rawData.map(r => r.os))].filter(o => o && o !== 'Unknown');
  const uniqueFiles = [...new Set(rawData.map(r => r.source_file))].filter(Boolean);
  
  // find valid date bounds
  const validTimestamps = rawData.map(r => r.timestamp).filter(ts => ts > 0);
  const minTs = validTimestamps.length ? Math.min(...validTimestamps) : null;
  const maxTs = validTimestamps.length ? Math.max(...validTimestamps) : null;

  res.json({
    browsers: uniqueBrowsers,
    operatingSystems: uniqueOS,
    files: uniqueFiles,
    dateRange: {
      minDate: minTs ? new Date(minTs).toISOString() : null,
      maxDate: maxTs ? new Date(maxTs).toISOString() : null
    }
  });
});

// dynamic filtering and grouping
app.get('/api/analyze', (req, res) => {
  const { groupBy = 'browser_name', startDate, endDate, browser, os, sourceFile } = req.query;

  const allowedColumns = ['browser_name', 'browser_version', 'os', 'os_version', 'device', 'year', 'month', 'day', 'source_file'];
  if (!allowedColumns.includes(groupBy)) {
    return res.status(400).json({ error: 'Invalid column exists.' });
  }

  // filter data
  const filteredData = rawData.filter(row => {
    if (startDate && row.timestamp < new Date(startDate).getTime()) return false;
    if (endDate && row.timestamp > new Date(`${endDate}T23:59:59.999Z`).getTime()) return false;
    if (browser && browser !== 'ALL' && row.browser_name !== browser) return false;
    if (os && os !== 'ALL' && row.os !== os) return false;
    if (sourceFile && sourceFile !== 'ALL' && row.source_file !== sourceFile) return false;

    // Filters out columns that don't have a value or are marked 'Unknown'
    let targetValue = row[groupBy];
    if (groupBy === 'browser_version') {
      if (!row.browser_version || row.browser_version === 'Unknown' || row.browser_version === '') return false;
      if (!row.browser_name || row.browser_name === 'Unknown' || row.browser_name === '') return false;
    } else if (groupBy === 'os_version') {
      if (!row.os_version || row.os_version === 'Unknown' || row.os_version === '') return false;
      if (!row.os || row.os === 'Unknown' || row.os === '') return false;
    } else {
      if (!targetValue || targetValue === 'Unknown' || targetValue === '') return false;
    }

    return true;
  });

  // group data
  const countsMap = {};
  const dailyTrendMap = {};
  const datesSet = new Set();

  filteredData.forEach(row => {
    // Label normalization logic (combines browser/os names with their versions)
    let label = row[groupBy];
    if (groupBy === 'browser_version') {
      label = `${row.browser_name} ${row.browser_version}`;
    } else if (groupBy === 'os_version') {
      label = `${row.os} ${row.os_version}`;
    }

    const labelStr = String(label);
    countsMap[labelStr] = (countsMap[labelStr] || 0) + 1;

    if (row.timestamp > 0) {
      const dateStr = new Date(row.timestamp).toISOString().split('T')[0];
      datesSet.add(dateStr);
      
      if (!dailyTrendMap[dateStr]) {
        dailyTrendMap[dateStr] = {};
      }
      dailyTrendMap[dateStr][labelStr] = (dailyTrendMap[dateStr][labelStr] || 0) + 1;
    }
  });

  // format and sort data for the chart
  const finalizedData = Object.entries(countsMap)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  const sortedDates = [...datesSet].sort();
  const allLabels = finalizedData.map(item => item.label);

  const trendDatasets = allLabels.map(label => {
    const dailyCounts = sortedDates.map(dateStr => {
      return dailyTrendMap[dateStr] && dailyTrendMap[dateStr][label] ? dailyTrendMap[dateStr][label] : 0;
    });
    return {
      label: label,
      data: dailyCounts
    };
  });

  res.json({
    totalAnalyzed: filteredData.length,
    data: finalizedData,
    trend: {
      labels: sortedDates,
      datasets: trendDatasets
    }
  });
});

loadAllData().then(() => {
  app.listen(PORT, () => console.log(`Browser Analytics Explorer ready on http://localhost:${PORT}`));
});