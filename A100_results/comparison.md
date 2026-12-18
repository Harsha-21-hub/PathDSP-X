# PathDSP-X · A100 final training · Baseline vs Enhanced

_made 09 Dec 2026 08:48_

## Settings (identical for both models per dataset)

|                | Enhanced · 5 studies (LOSO)   | Baseline · 5 studies (LOSO)   | Enhanced · GDSC   | Baseline · GDSC   |
|:---------------|:------------------------------|:------------------------------|:------------------|:------------------|
| model          | Enhanced                      | Baseline                      | Enhanced          | Baseline          |
| dataset        | csa-ALL                       | csa-ALL                       | input             | input             |
| evaluation     | loso                          | loso                          | mixed             | mixed             |
| all-data model | True                          | True                          | True              | True              |
| models trained | 6                             | 6                             | 11                | 11                |
| upgrades       | C·E·F·G·M·R·S                 | C·E·F·G·R·S                   | C·E·F·G·Z         | C·E·F·G·Z         |
| epochs         | 800                           | 800                           | 800               | 800               |
| patience       | 30                            | 30                            | 30                | 30                |
| batch          | 64                            | 64                            | 8                 | 8                 |
| lr             | 0.0004                        | 0.0004                        | 0.0004            | 0.0004            |
| optimizer      | adamax                        | adamax                        | adamax            | adamax            |
| init           | he_normal                     | he_normal                     | he_normal         | he_normal         |
| dropout        | 0.1                           | 0.1                           | 0.1               | 0.1               |
| weight_decay   | 1e-05                         | 1e-05                         | 1e-05             | 1e-05             |
| clip           | 5.0                           | 5.0                           | 5.0               | 5.0               |
| target         | study_z                       | study_z                       | drug_z            | drug_z            |
| loss           | mse                           | mse                           | mse               | mse               |
| val_metric     | global                        | global                        | global            | global            |
| plateau        | True                          | True                          | True              | True              |
| ema            | True                          | True                          | True              | True              |
| rank           | True                          | True                          | False             | False             |
| rank_weight    | 0.5                           | 0.5                           | 0.5               | 0.5               |
| mol            | True                          | False                         | False             | False             |
| ensemble       | 1                             | 1                             | 1                 | 1                 |
| arch           | graph                         |                               | graph             |                   |
| g_dim          | 32                            |                               | 32                |                   |
| g_layers       | 2                             |                               | 2                 |                   |
| g_tau          | 0.05                          |                               | 0.05              |                   |
| seed           | 42                            | 42                            | 42                | 42                |
| folds          | 5                             | 5                             | 10                | 10                |

## Every run

| run                         | evaluation      |   folds |   pairs |   RMSE |   RMSE_sd |    MAE |   MAE_sd |     R2 |    R2_sd |    PCC |   PCC_sd |    SCC |   SCC_sd |   per_drug_PCC | per_drug_PCC_sd   |   90% coverage |   90% half-width |   CCLE external RMSE |   CCLE external PCC | time    | all-data model   | state    |
|:----------------------------|:----------------|--------:|--------:|-------:|----------:|-------:|---------:|-------:|---------:|-------:|---------:|-------:|---------:|---------------:|:------------------|---------------:|-----------------:|---------------------:|--------------------:|:--------|:-----------------|:---------|
| Enhanced · 5 studies (LOSO) | Leave-study-out |       5 |  587709 | 0.1296 |    0.0218 | 0.0988 |   0.016  | 0.3182 |   0.2941 | 0.6644 |   0.151  | 0.571  |   0.1722 |         0.3736 |                   |         0.8646 |           0.209  |             nan      |            nan      | 3h 26m  | True             | finished |
| Baseline · 5 studies (LOSO) | Leave-study-out |       5 |  587709 | 0.1311 |    0.0223 | 0.1004 |   0.0169 | 0.3009 |   0.3098 | 0.6607 |   0.1518 | 0.5624 |   0.1714 |         0.3723 |                   |         0.8629 |           0.2112 |             nan      |            nan      | 1h 09m  | True             | finished |
| Enhanced · GDSC             | Mixed           |      10 |   37732 | 0.3971 |    0.0069 | 0.2937 |   0.0045 | 0.8912 | nan      | 0.9442 | nan      | 0.9174 | nan      |         0.748  |                   |         0.9005 |           0.6187 |               0.9561 |              0.783  | 2h 22m  | True             | finished |
| Baseline · GDSC             | Mixed           |      10 |   37732 | 0.3952 |    0.0082 | 0.2927 |   0.0055 | 0.8922 | nan      | 0.9447 | nan      | 0.918  | nan      |         0.7537 |                   |         0.9009 |           0.6181 |               0.9727 |              0.7693 | 58m 28s | True             | finished |

## Baseline vs Enhanced

|                                                      | 0                        | 1                        |
|:-----------------------------------------------------|:-------------------------|:-------------------------|
| dataset                                              | csa-ALL                  | input                    |
| evaluation                                           | Leave-study-out          | Mixed                    |
| RMSE Baseline                                        | 0.13111352866531328      | 0.395244335297041        |
| RMSE Enhanced                                        | 0.12962683172108727      | 0.3970938199950314       |
| RMSE Δ                                               | -0.0014866969442260125   | 0.0018494846979904       |
| RMSE better                                          | Enhanced                 | Baseline                 |
| MAE Baseline                                         | 0.10037883999285743      | 0.2927164170995442       |
| MAE Enhanced                                         | 0.09881729321816562      | 0.2936739117194954       |
| MAE Δ                                                | -0.0015615467746918077   | 0.0009574946199512047    |
| MAE better                                           | Enhanced                 | Baseline                 |
| R2 Baseline                                          | 0.3008953064993114       | 0.8921971467257518       |
| R2 Enhanced                                          | 0.31822731826681644      | 0.8911858927090713       |
| R2 Δ                                                 | 0.01733201176750504      | -0.0010112540166804518   |
| R2 better                                            | Enhanced                 | Baseline                 |
| PCC Baseline                                         | 0.6606510893092874       | 0.9447279429469471       |
| PCC Enhanced                                         | 0.664401061542357        | 0.9442297411011216       |
| PCC Δ                                                | 0.0037499722330696095    | -0.0004982018458254966   |
| PCC better                                           | Enhanced                 | Baseline                 |
| SCC Baseline                                         | 0.5623626207699153       | 0.9180007806642153       |
| SCC Enhanced                                         | 0.5709566369199448       | 0.9174363968311644       |
| SCC Δ                                                | 0.008594016150029526     | -0.0005643838330509077   |
| SCC better                                           | Enhanced                 | Baseline                 |
| per_drug_PCC Baseline                                | 0.3722839967971071       | 0.7536699360806477       |
| per_drug_PCC Enhanced                                | 0.37359927650615965      | 0.7479812078188304       |
| per_drug_PCC Δ                                       | 0.0013152797090525414    | -0.005688728261817322    |
| per_drug_PCC better                                  | Enhanced                 | Baseline                 |
| current website Baseline (RMSE / PCC / per-drug PCC) | 0.1263 / 0.6530 / 0.3578 | 0.4015 / 0.9428 / 0.7533 |
| current website Enhanced (RMSE / PCC / per-drug PCC) | 0.1308 / 0.6603 / 0.3733 | 0.3969 / 0.9443 / 0.7526 |

## Paired fold-by-fold test (same folds)

| dataset   | evaluation      | same folds   |   folds |   mean ΔRMSE (Enhanced − Baseline) |   Enhanced wins |   Baseline wins |   p sign |   p Wilcoxon |   p t-test | verdict                                                                                      |
|:----------|:----------------|:-------------|--------:|-----------------------------------:|----------------:|----------------:|---------:|-------------:|-----------:|:---------------------------------------------------------------------------------------------|
| csa-ALL   | Leave-study-out | True         |       5 |                        -0.0014867  |               4 |               1 | 0.375    |        0.125 |   0.115026 | Enhanced has the lower RMSE by 0.0015 on average, on 4 of 5 folds; no test reaches p < 0.05  |
| input     | Mixed           | True         |      10 |                         0.00187157 |               4 |               6 | 0.753906 |        0.375 |   0.271779 | Baseline has the lower RMSE by 0.0019 on average, on 6 of 10 folds; no test reaches p < 0.05 |

## Leave-study-out per study

| model    | held-out study   |   pairs |   RMSE |    MAE |      R2 |    PCC |    SCC |
|:---------|:-----------------|--------:|-------:|-------:|--------:|-------:|-------:|
| Enhanced | CTRPv2           |  286665 | 0.1486 | 0.1137 | -0.0576 | 0.4663 | 0.364  |
| Enhanced | GDSCv1           |  171940 | 0.1488 | 0.1126 |  0.1724 | 0.5574 | 0.4501 |
| Enhanced | GDSCv2           |  114644 | 0.1331 | 0.098  |  0.2451 | 0.6867 | 0.5659 |
| Enhanced | CCLE             |    9519 | 0.0966 | 0.0743 |  0.6409 | 0.8099 | 0.6833 |
| Enhanced | gCSI             |    4941 | 0.1211 | 0.0955 |  0.5903 | 0.8016 | 0.7915 |
| Baseline | CTRPv2           |  286665 | 0.1527 | 0.1177 | -0.1161 | 0.4558 | 0.3542 |
| Baseline | GDSCv2           |  114644 | 0.1345 | 0.0995 |  0.2294 | 0.6814 | 0.5424 |
| Baseline | CCLE             |    9519 | 0.0972 | 0.0745 |  0.6363 | 0.8086 | 0.6837 |
| Baseline | GDSCv1           |  171940 | 0.1484 | 0.1129 |  0.1766 | 0.562  | 0.4524 |
| Baseline | gCSI             |    4941 | 0.1228 | 0.0973 |  0.5783 | 0.7955 | 0.7791 |
