# Browser Analytics Explorer

## Getting Started

1. Prerequisites
Ensure you have Node.js installed on your machine (v16+ recommended).

2. Installation
Install the minimal required packages:

```
npm install
```

3. Populating Data
Add your logs inside `raw-data` folder.

The application looks specifically for files ending with a .csv extension.


4. Running the Application
Start the Node.js server using the default npm script:

```
npm start
```

## Expected CSV Data Schema
Input CSV headers should be:

```
"Browser name","Browser version","Browser version major","Browser version minor","Operating System","Operating System version","Operating System version major","Operating System version minor","Device","Event timestamp"
```
