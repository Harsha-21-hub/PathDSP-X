# PathDSP-X

**Cross-Study, Ranking-Aware and Calibrated Pathway-Based Prediction of Cancer Drug Sensitivity**

Team G1589 (CSM, NGIT): Isha Damani, Akshadaa Kalyankar, Sri Harsha Sorra, Rishith Koduri, Shiva Rama Reddy Muchinthala.
Mentor: Dr. T. Swathi. Base paper: Tang & Gottlieb, *PathDSP*, Scientific Reports 11, 3128 (2021).

PathDSP-X predicts how strongly a cancer cell line responds to a drug. It runs on your own computer as a website:
a Python server (FastAPI + PyTorch) and a web page (HTML, CSS and JavaScript, no build step).

---

## The four models

The website shows these four models, and only these four, on every page (visitor and admin mode).
**Baseline** is the PathDSP network (Tang & Gottlieb 2021); **Enhanced** is PathDSP-X, the pathway graph model.
All four come from one final training on an A100 GPU (9 Dec 2026): for each dataset, Baseline and Enhanced were trained
with **identical settings**, on the same folds (seed 42), so the comparison is fair.

| Model | What it is | Data | Response | Held-out score |
| --- | --- | --- | --- | --- |
| **Baseline (IC50)** | the PathDSP network | GDSC `input.txt` (37,732 pairs) | −log10 IC50 | 10-fold CV: RMSE 0.395, PCC 0.945, per-drug PCC 0.754 · CCLE external: RMSE 0.973, PCC 0.769 |
| **Enhanced (IC50)** | PathDSP-X: the 196 PID pathways as a graph with drug-conditioned attention | GDSC `input.txt` (37,732 pairs) | −log10 IC50 | 10-fold CV: RMSE 0.397, PCC 0.944, per-drug PCC 0.748 · CCLE external: RMSE 0.956, PCC 0.783 |
| **Baseline (AAC)** | the PathDSP network | all 5 CSA studies: CCLE, CTRPv2, gCSI, GDSCv1, GDSCv2 (587,709 pairs) | AAC | leave-study-out: RMSE 0.131, PCC 0.661, per-drug PCC 0.372 |
| **Enhanced (AAC)** | PathDSP-X: the pathway graph plus a drug structure encoder | all 5 CSA studies (587,709 pairs) | AAC | leave-study-out: RMSE 0.130, PCC 0.664, per-drug PCC 0.374 |

Training settings, the same for Baseline and Enhanced: AdaMax, lr 0.0004 (halved on a plateau), weight decay 1e-5,
dropout 0.1, clip 5, He-normal init, MSE loss, EMA weights, early stopping on the global validation RMSE (10 % of the
training pairs), up to 800 epochs with patience 30. GDSC: batch 8, drug-wise z target. 5 studies: batch 64, study-wise z
target, ranking loss (weight 0.5). Each run has its held-out test folds and an all-data model (the one the website uses).

In short: on GDSC the two are statistically equal (paired test over 10 folds, p ≥ 0.27), and Enhanced transfers better
to the external CCLE set. Across studies Enhanced is better on every metric and on 4 of the 5 held-out studies.

| Model | Run and model id (in `runs/` and `models/`) |
| --- | --- |
| Baseline (IC50) | `20261209-050023_PathDSP_input_A100-base_gdsc` |
| Enhanced (IC50) | `20261209-050022_PathDSP-X_input_A100-enh_gdsc` |
| Baseline (AAC) | `20261209-050021_PathDSP_csa-ALL_A100-base_csa` |
| Enhanced (AAC) | `20261209-050020_PathDSP-X_csa-ALL_A100-enh_csa` |

The notebook that trained them is `aikosh/PathDSP-X_A100_final_training.ipynb`; its comparison tables are in
`A100_results/`.

Lower RMSE is better; higher PCC is better. *Per-drug PCC* measures how well a model ranks the cell lines of one
drug, which is what matters when choosing a drug.

---

## Start the website (Windows)

1. Put the data and the four models in place (see **Data and models** below).
2. Double-click **`start.bat`**. It
   1. creates the Python environment `.venv` the first time;
   2. installs any missing package (PyTorch with CUDA is about 2–3 GB, downloaded once);
   3. checks the project files, the models and the datasets;
   4. checks the account database (MongoDB Atlas, or the local file when there is no `.env`);
   5. opens **http://127.0.0.1:8765** in your browser.
3. Keep the black window open while you use the site. Close it to stop the server.

`start.bat full` runs every check again. To start without opening a browser, or on another port:
`.venv\Scripts\python app.py --no-browser --port 9000`.

---

## Pages

| Page | Who sees it | What it does |
| --- | --- | --- |
| **World** | everyone | The 3-D intro: seven scenes about the problem, the pathway graph and the result. *Sign in* is at the bottom right. |
| **Predict** | everyone | Pick a model, a drug and a cell line. Shows the predicted response, a 90 % range, where the cell line ranks for that drug, the measured value when one exists, the pathways that moved the prediction, and the baseline against the enhanced model for the same pair. |
| **Sensitivity map** | everyone | One drug against every cell line of the model's dataset, ranked from most sensitive to most resistant, grouped by tissue. |
| **Results** | everyone | Held-out scores, predicted against measured, 90 % ranges, pathway attribution, the baseline and enhanced models side by side, and correlation matrices. |
| **History** | signed-in users | Every prediction you ran, saved with its full answer; opening one shows it again without predicting again. A profile card for your photo, name, email, date of birth and password. |
| **Train** | admin mode | Train the **Baseline** (PathDSP network) or the **Enhanced** (PathDSP-X pathway graph) model on a dataset, with the upgrade switches C, D, E, F, G, R, H and M. |
| **Live** | admin mode | The training run, read every second: progress, losses, GPU use and the finished models. |

The **Admin** switch is in the dashboard header. It appears only for accounts registered with the admin PIN.

---

## Accounts

- **Register:** full name, email, password and date of birth; a photo and the admin PIN are optional.
- **Sign in** with email and password. **Forgot password:** email + date of birth, then choose a new password.
- **Where accounts are kept:** in MongoDB Atlas when `.env` is set, otherwise in `data/accounts.db` on this computer.
- **Security:** passwords are stored only as salted PBKDF2-SHA256 hashes; the session is an HTTP-only, same-site
  cookie; sign-in, registration and reset are rate-limited; the server sends security headers (CSP, no framing).

Create `.env` in the project folder. It is listed in `.gitignore` and is never pushed:

```
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority&appName=PathDSP-X
MONGODB_DB=pathdspx
PDX_ADMIN_PIN=<your admin PIN>
```

---

## Data and models

The code is on GitHub. Data, models and runs are too large for git and are **not pushed** (see `.gitignore`).

| Folder | What must be in it |
| --- | --- |
| `data/` | `input.zip` (GDSC, Zenodo 7532963), `processed_data_GDSC.zip` (for the CCLE external test), `csa/` (the 5 IMPROVE CSA studies); `cache/` is built automatically |
| `models/` | the four models above: one `.pt` and one `.json` each |
| `runs/` | the four run folders above: held-out folds, predictions, 90 % ranges, SHAP and the CCLE external test |
| `refs/` | `cell_info.tsv`, `drug_info.tsv`, `c2.cp.pid.v2024.1.Hs.symbols.gmt` (in git) |

Data, models and runs are attached to the GitHub release
[PathDSP-X v1.1: data and the final A100 models](https://github.com/Harsha-21-hub/PathDSP-X/releases/latest):
**PathDSP-X data** (`PathDSP-X_data.zip`), **PathDSP-X model** (`PathDSP-X_models.zip`) and **PathDSP-X runs**
(`PathDSP-X_runs.zip`). Extract them next to `app.py`.
The website uses only the four models listed above.

`data/csa/` can be rebuilt from the raw benchmark files with `tools/build_csa.py`.

---

## Folder structure

```
PathDSP-X/
├─ app.py                starts the web server (FastAPI + uvicorn): the /api routes and the web/ folder
├─ start.bat             one double-click: check, install what is missing, open the website
├─ train.py              training worker (started by the Train page; also a command-line tool)
├─ requirements.txt      Python packages
├─ core/                 machine learning, no website code
│  ├─ config.py          paths, model definitions and defaults, datasets, upgrade switches
│  ├─ data.py            dataset loaders (input.txt, processed_data, your own files) and the cache
│  ├─ csa.py             the 5 IMPROVE CSA studies, their splits, leave-study-out
│  ├─ nets.py            the PathDSP network (Baseline)
│  ├─ graph.py           the PathDSP-X pathway graph model (Enhanced)
│  ├─ pathways.py        the 196 PID pathways and their links
│  ├─ molenc.py          drug graph encoder (upgrade M)
│  ├─ engine.py          GPU training pool: many fold models at once
│  ├─ runner.py          one training run: folds, result files, SHAP, CCLE test
│  ├─ metrics.py         RMSE, MAE, R², PCC, Spearman, per-drug PCC
│  ├─ explain.py         SHAP pathway attribution
│  ├─ uncertainty.py     calibrated 90 % ranges (conformal)
│  ├─ compare.py         paired fold-by-fold tests
│  ├─ blend.py, gbm.py   run blending and tree-model code paths (used by the Compare tools)
│  └─ store.py           run and model files, the predictor
├─ server/               the website's backend
│  ├─ api.py             the /api routes
│  ├─ views.py           builds each page's data; the four models are chosen here (PICKS)
│  ├─ services.py        cached datasets and models, GPU state, starting and stopping runs
│  ├─ accounts.py        accounts: MongoDB Atlas or local SQLite, history, profile, photos
│  └─ guard.py           rate limits, admin check, local-only checks
├─ web/                  the website
│  ├─ index.html, css/app.css
│  ├─ js/                main.js (pages, admin mode) · world.js (3-D intro) · predict.js · map.js · results.js ·
│  │                     history.js · auth.js (sign-in dialog) · train.js · live.js · ui.js · charts.js
│  ├─ vendor/            Three.js, GSAP, Lenis (local copies, works offline)
│  └─ fonts/  img/  data/
├─ tools/
│  ├─ setup_env.py       used by start.bat: installs and checks packages, checks the database
│  ├─ build_csa.py, csa_features.py   rebuild data/csa
│  └─ build_web_data.py  data files of the 3-D intro
├─ final/                final validation results (Nov 2026): FINAL_SUMMARY.md and one folder per step
├─ refs/                 cell line, drug and pathway reference tables
├─ data/  models/  runs/ large files, not in git
└─ design.md             design notes of the website
```

---

## Train from the command line

```bat
.venv\Scripts\python train.py --model paper --data input --schemes mixed
.venv\Scripts\python train.py --model graph --data csa-ALL --schemes loso --target study_z --rank --mol
.venv\Scripts\python train.py --resume <run_id>
```

`--model paper` is the Baseline network and `--model graph` the Enhanced (PathDSP-X) model.
`train.py --help` lists every option. The Train page offers more switches (E, F, G) than the command line.

---

## Metrics

- **RMSE, MAE:** mean ± sd over the folds (leave-study-out: over the 5 held-out studies).
- **R², PCC, Spearman:** on all held-out predictions together.
- **Per-drug PCC:** the mean, over drugs, of the correlation between measured and predicted response across that
  drug's cell lines. A model that only knows how strong each drug is scores 0 here.
- **90 % range:** a conformal interval; on held-out pairs the measured value falls inside it about 90 % of the time.

---

Research use only. Predictions are for cell lines in the laboratory and are not medical advice.
