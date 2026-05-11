# Estonian Business Registry Importer

Simple CLI tool for downloading Estonian Business Registry data into SQLite, then searching companies by name, status, city/county, email, and website.

## 1) Quick start

Run these commands in your project folder:

```bash
cd ariregister
npm install

# Import core company data
npm start -- import

# Import contacts (email + website)
npm start -- import-general

# Check database stats
npm start -- stats
```

## 2) Command cheat sheet

### Show help

```bash
npm start -- --help
```

### Search companies

```bash
# By company name
npm start -- search --name "Tallinn"

# By status
npm start -- search --status "Registrisse kantud"

# By city/county text (partial match works)
npm start -- search --county "Tartu"
npm start -- search --county "Harju maakond"

# By email
npm start -- search --contact "@" --contact-type email

# By website/domain
npm start -- search --contact ".ee" --contact-type website

# More rows + JSON output
npm start -- search --name "OÜ" --limit 50 --format json
```

### Get one company by registry code

```bash
npm start -- get --code 12345678
```

### Export filtered results to CSV

```bash
npm start -- export --status "Registrisse kantud" --county "Tartu" --out tartu_active.csv
```

## 3) City/county searches (what places can you use?)

The `--county` filter matches text inside the location field, so you can search by:

- city name (example: `Tallinn`, `Tartu`, `Pärnu`, `Narva`)
- district name (example: `Pirita`, `Kesklinn`)
- county name (example: `Harju maakond`, `Tartu maakond`)

Examples:

```bash
npm start -- search --county "Tallinn"
npm start -- search --county "Tartu"
npm start -- search --county "Pärnu"
npm start -- search --county "Narva"
npm start -- search --county "Kuressaare"
```

To see available place values in your own database:

```bash
npm start -- stats
```

That prints top location values so you can copy exact place names.

## 4) Output formats

```bash
npm start -- search --name "Tallinn" --format table   # default
npm start -- search --name "Tallinn" --format json
npm start -- search --name "Tallinn" --format csv
```

## 5) Important notes

- First import can take time (large dataset).
- Contacts search (`--contact-type email|website`) is best after running `import-general`.
- Default database file is `registry.db` in the project root.

## 6) Requirements

- Node.js 18+
- npm

## Data source

Data comes from [RIK open data](https://www.rik.ee/) (CC BY-SA 4.0):

```text
https://avaandmed.ariregister.rik.ee/sites/default/files/avaandmed/ettevotja_rekvisiidid__lihtandmed.csv.zip
```
# import-ariregister
