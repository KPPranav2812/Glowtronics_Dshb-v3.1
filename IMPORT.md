# Adding new sales data (drag & drop)

1. Drop an Excel (.xlsx/.xls) or CSV file anywhere on the dashboard (or use **Add new data** in the left panel).
2. **Check the columns.** They are matched automatically (Date, Customer, Product, Quantity, Amount are required;
   Sales type, Invoice no., Customer ID, Product ID are optional). Change any that look wrong. Day-first dates (31/03/2025) are assumed.
3. **Check data →** The server compares the file with the database: existing customers/products are matched by name
   (case and spacing ignored), rows already saved are skipped as duplicates, bad rows are listed.
4. **Open preview dashboard.** Choose **Old + New** or **New data only**. Nothing is saved yet (amber "PREVIEW" bar).
5. **Save to database…** needs two confirmations (review, then type SAVE). After saving, old + new is the saved baseline
   and the next file is compared against it.
6. **Import history → Undo…** removes exactly the rows one import added (type UNDO).

## Things to know
* **Write access:** saving needs a MongoDB user with *readWrite* on your database (a read-only user cannot save).
* **Save password:** set `IMPORT_KEY=something` in `.env` and saving/undoing will ask for it. The app has no login, so do this
  before anyone else can reach the backend.
* **Duplicate rule:** same invoice no. + product + customer + date + quantity + amount.
* **New products/customers** get the next free numeric ids; sector / sales area are copied from that customer's / product's earlier lines (else "Others").
* **Rows are tagged** `import_batch`, `imported_at`, `source_file`. Manual undo in Compass: `db.transactions.deleteMany({ import_batch: "<id>" })`.
* Excel files are read in the browser with SheetJS (loaded from a CDN); CSV works fully offline.
