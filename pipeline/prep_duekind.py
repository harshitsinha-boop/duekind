"""
DueKind offline pipeline.

Input : UCI "Default of Credit Card Clients" (30,000 real card holders, Taiwan, Apr–Sep 2005).
        Put the .xls in data/raw/ (or pass a path). https://archive.ics.uci.edu/dataset/350
Output: data/processed/accounts.csv         – today's call queue (accounts overdue now)
        data/processed/payment_history.csv  – 6 months of payment behaviour per queued account
        data/processed/model_metrics.csv    – honest, out-of-sample model metrics for /evals

What is real vs synthetic:
  REAL      – credit limit, 6 months of repayment status, bills, payments, and whether the
              person defaulted next month (used only for evals).
  SYNTHETIC – names, masked phone numbers, city, market (India/UAE), language, product.
              Amounts are converted from NT$ with a fixed illustrative rate (config/policy.json).
Fairness  – gender, marital status, education and age are NOT used by the model.
"""
from __future__ import annotations

import glob
import json
import os
import sys
import zipfile

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "data", "processed")
POLICY = json.load(open(os.path.join(ROOT, "config", "policy.json")))
SEED = 42
rng = np.random.default_rng(SEED)


def find_raw() -> str:
    if len(sys.argv) > 1:
        return sys.argv[1]
    hits = glob.glob(os.path.join(RAW, "*.xls*")) + glob.glob(os.path.join(RAW, "*.csv"))
    if hits:
        return hits[0]
    zips = glob.glob(os.path.join(RAW, "*.zip"))
    for z in zips:
        with zipfile.ZipFile(z) as zf:
            for n in zf.namelist():
                if n.lower().endswith((".xls", ".xlsx", ".csv")):
                    zf.extract(n, RAW)
                    return os.path.join(RAW, n)
    sys.exit("Put the UCI 'default of credit card clients' file (.xls/.zip) in data/raw/")


def load(path: str) -> pd.DataFrame:
    if path.lower().endswith(".csv"):
        df = pd.read_csv(path)
    else:
        df = pd.read_excel(path, header=1)
    df.columns = [str(c).strip() for c in df.columns]
    df = df.rename(columns={"default payment next month": "default_next_month", "PAY_0": "PAY_1"})
    if "default.payment.next.month" in df.columns:
        df = df.rename(columns={"default.payment.next.month": "default_next_month"})
    return df


def features(df: pd.DataFrame) -> pd.DataFrame:
    X = pd.DataFrame(index=df.index)
    X["credit_limit"] = df["LIMIT_BAL"]
    for i in range(1, 7):
        X[f"status_m{i}"] = df[f"PAY_{i}"]            # m1 = most recent month
        X[f"bill_m{i}"] = df[f"BILL_AMT{i}"]
        X[f"paid_m{i}"] = df[f"PAY_AMT{i}"]
    X["months_late_6m"] = (df[[f"PAY_{i}" for i in range(1, 7)]] > 0).sum(axis=1)
    X["utilisation"] = (df["BILL_AMT1"] / df["LIMIT_BAL"].clip(lower=1)).clip(-1, 5)
    X["last_pay_ratio"] = (df["PAY_AMT1"] / df["BILL_AMT2"].clip(lower=1)).clip(0, 5)
    X["avg_pay_ratio_3m"] = np.mean([(df[f"PAY_AMT{i}"] / df[f"BILL_AMT{i+1}"].clip(lower=1)).clip(0, 5) for i in range(1, 4)], axis=0)
    X["zero_pay_months_3m"] = (df[["PAY_AMT1", "PAY_AMT2", "PAY_AMT3"]] == 0).sum(axis=1)
    X["bill_growth_6m"] = ((df["BILL_AMT1"] - df["BILL_AMT6"]) / df["LIMIT_BAL"].clip(lower=1)).clip(-3, 3)
    return X


GROUPS = {
    "behind_now": ["status_m1"],
    "late_history": ["status_m2", "status_m3", "status_m4", "status_m5", "status_m6", "months_late_6m"],
    "utilisation": ["utilisation", "bill_m1", "bill_m2", "bill_m3", "bill_m4", "bill_m5", "bill_m6", "credit_limit"],
    "payments": ["paid_m1", "paid_m2", "paid_m3", "paid_m4", "paid_m5", "paid_m6", "last_pay_ratio", "avg_pay_ratio_3m", "zero_pay_months_3m"],
    "balance_trend": ["bill_growth_6m"],
}


def reason(group: str, row: pd.Series) -> str:
    if group == "behind_now":
        m = int(row["status_m1"])
        return f"Currently {m} month{'s' if m != 1 else ''} behind on payments"
    if group == "late_history":
        return f"Paid late in {int(row['months_late_6m'])} of the last 6 months"
    if group == "utilisation":
        return f"Balance is {row['utilisation']:.0%} of the credit limit"
    if group == "payments":
        if row["zero_pay_months_3m"] >= 2:
            return f"No payment in {int(row['zero_pay_months_3m'])} of the last 3 months"
        return f"Last payment covered only {row['last_pay_ratio']:.0%} of the bill"
    if group == "balance_trend":
        return "Balance has kept growing over 6 months" if row["bill_growth_6m"] > 0 else "Balance is shrinking but still overdue"
    return group


IN_FIRST = ["Aarav", "Vivaan", "Aditya", "Rohan", "Karan", "Arjun", "Rahul", "Sanjay", "Vikram", "Amit", "Neha", "Priya", "Ananya", "Pooja", "Sneha", "Kavya", "Meera", "Isha", "Riya", "Divya", "Imran", "Farhan", "Zoya", "Simran", "Gurpreet", "Lakshmi", "Suresh", "Ramesh", "Deepak", "Nikhil"]
IN_LAST = ["Sharma", "Verma", "Iyer", "Reddy", "Nair", "Patel", "Gupta", "Mehta", "Singh", "Khan", "Das", "Rao", "Joshi", "Kulkarni", "Menon", "Chopra", "Bose", "Agarwal", "Pillai", "Shaikh"]
AE_FIRST = ["Ahmed", "Mohammed", "Omar", "Khalid", "Yousef", "Hamdan", "Saeed", "Rashid", "Fatima", "Mariam", "Aisha", "Noora", "Hessa", "Layla", "Sara", "Ravi", "Joseph", "Anil", "Maria", "Thomas"]
AE_LAST = ["Al Mansoori", "Al Nuaimi", "Al Hashimi", "Al Suwaidi", "Al Mazrouei", "Al Shamsi", "Al Kaabi", "Haddad", "Khoury", "Nair", "Fernandes", "D'Souza", "Menon", "Kapoor", "Rahman"]
IN_CITY = ["Bengaluru", "Mumbai", "Delhi NCR", "Pune", "Hyderabad", "Chennai", "Jaipur", "Lucknow", "Indore", "Kolkata", "Ahmedabad", "Kochi"]
AE_CITY = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Ras Al Khaimah", "Al Ain"]
IN_PRODUCT = ["Credit card", "Salary advance", "Personal loan", "BNPL"]
AE_PRODUCT = ["Credit card", "BNPL", "Personal loan"]


def bucket(m: int) -> str:
    return "1-30 days" if m <= 1 else "31-60 days" if m == 2 else "61-90 days" if m == 3 else "90+ days"


def main() -> None:
    path = find_raw()
    df = load(path)
    print(f"loaded {len(df):,} rows from {os.path.basename(path)}")
    X = features(df)
    y = df["default_next_month"].astype(int).values

    params = dict(n_estimators=400, learning_rate=0.03, num_leaves=31, min_child_samples=40, subsample=0.8, subsample_freq=1, colsample_bytree=0.8, reg_lambda=1.0, random_state=SEED, verbose=-1)

    # 1) Honest hold-out evaluation (20% never seen in training)
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, stratify=y, random_state=SEED)
    gbm = lgb.LGBMClassifier(**params).fit(Xtr, ytr)
    p_gbm = gbm.predict_proba(Xte)[:, 1]
    logit = make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)).fit(Xtr, ytr)
    p_log = logit.predict_proba(Xte)[:, 1]
    rule = Xte["status_m1"].clip(lower=0).values + 0.01 * Xte["months_late_6m"].values  # what a human would do: sort by months behind
    k = int(len(yte) * 0.2)
    top = np.argsort(-p_gbm)[:k]
    metrics = [
        ("auc_gbm", roc_auc_score(yte, p_gbm), "LightGBM AUC on a 20% hold-out set (6,000 people never seen in training)"),
        ("auc_logit", roc_auc_score(yte, p_log), "Logistic-regression baseline AUC on the same hold-out"),
        ("auc_rule", roc_auc_score(yte, rule), "Simple human rule baseline: sort by months currently behind"),
        ("precision_top20", yte[top].mean(), "Default rate among the 20% the model ranks riskiest (hold-out)"),
        ("base_rate", yte.mean(), "Default rate across everyone in the hold-out"),
        ("n_test", len(yte), "Hold-out size"),
    ]

    # 2) Out-of-fold scores so every account's score comes from a model that never saw it
    oof = np.zeros(len(X))
    contrib = np.zeros((len(X), X.shape[1] + 1))
    for tr, te in StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED).split(X, y):
        m = lgb.LGBMClassifier(**params).fit(X.iloc[tr], y[tr])
        oof[te] = m.predict_proba(X.iloc[te])[:, 1]
        contrib[te] = m.predict(X.iloc[te], pred_contrib=True)
    cols = list(X.columns)
    gcontrib = pd.DataFrame({g: contrib[:, [cols.index(c) for c in cs]].sum(axis=1) for g, cs in GROUPS.items()})

    # 3) Today's queue: accounts overdue right now with money owed
    q = df.index[(df["PAY_1"] >= 1) & (df["BILL_AMT1"] > 0)]
    print(f"queue: {len(q):,} accounts overdue now")
    market = np.where(rng.random(len(df)) < 0.15, "AE", "IN")
    rows, hist = [], []
    for idx in q:
        r, xr = df.loc[idx], X.loc[idx]
        mk = market[idx]
        cur = "AED" if mk == "AE" else "INR"
        fx = POLICY["fx"][cur]
        lang = rng.choice(["en", "ar"], p=[0.55, 0.45]) if mk == "AE" else rng.choice(["en", "hinglish", "hi"], p=[0.30, 0.45, 0.25])
        first, last = (AE_FIRST, AE_LAST) if mk == "AE" else (IN_FIRST, IN_LAST)
        name = f"{rng.choice(first)} {rng.choice(last)}"
        phone = (f"+971 5{rng.integers(0,9)} ••• ••{rng.integers(10,99)}" if mk == "AE" else f"+91 9{rng.integers(0,9)}••• •••{rng.integers(10,99)}")
        months = int(r["PAY_1"])
        bkt = bucket(months)
        strategy = {"1-30 days": "Gentle reminder", "31-60 days": "Payment plan", "61-90 days": "Payment plan", "90+ days": "Partial settlement"}[bkt]
        hardship = months >= 2 and xr["zero_pay_months_3m"] >= 3 and xr["utilisation"] > 0.9
        if hardship:
            strategy = "Hardship check"
        pol = POLICY["strategies"][strategy]
        due = float(r["BILL_AMT1"]) * fx
        p_default = float(oof[idx])
        p_pay = 1 - p_default
        exp_rec = due * p_pay * pol["recovery_factor"]
        urgency = POLICY["urgency_by_bucket"][bkt]
        g = gcontrib.loc[idx].sort_values(ascending=False)
        drivers = [reason(name_, xr) for name_, v in g.items() if v > 0][:3]
        while len(drivers) < 3:
            drivers.append(reason(["behind_now", "late_history", "payments"][len(drivers)], xr))
        rows.append(dict(
            id=f"DK{int(r['ID']):05d}", name=name, phone_masked=phone, market=mk, city=rng.choice(AE_CITY if mk == "AE" else IN_CITY),
            language=lang, verify_year=int(2005 - r["AGE"]), product=rng.choice(AE_PRODUCT if mk == "AE" else IN_PRODUCT), currency=cur,
            credit_limit=round(float(r["LIMIT_BAL"]) * fx), amount_due=round(due), amount_due_inr=round(float(r["BILL_AMT1"]) * POLICY["fx"]["INR"]),
            months_behind=months, dpd_bucket=bkt, strategy=strategy, human_review=int(pol["human_review"]),
            offer_min_first_payment=int(round(due * pol["min_first_payment_pct"] / 100, -1)), offer_max_installments=pol["max_installments"], offer_max_discount_pct=pol["max_discount_pct"],
            risk_score=round(p_default * 100, 1), p_pay=round(p_pay, 4), expected_recovery=round(exp_rec), priority_raw=float(r["BILL_AMT1"]) * POLICY["fx"]["INR"] * p_pay * pol["recovery_factor"] * urgency,  # INR-equivalent so India and UAE rank on one scale
            driver_1=drivers[0], driver_2=drivers[1], driver_3=drivers[2],
            months_late_6m=int(xr["months_late_6m"]), utilisation=round(float(xr["utilisation"]), 3), zero_pay_months_3m=int(xr["zero_pay_months_3m"]),
            defaulted_next_month=int(y[idx]),
        ))
        for i in range(1, 7):
            hist.append(dict(account_id=f"DK{int(r['ID']):05d}", months_ago=i - 1, status=int(r[f"PAY_{i}"]), bill=round(float(r[f"BILL_AMT{i}"]) * fx), paid=round(float(r[f"PAY_AMT{i}"]) * fx)))
    acc = pd.DataFrame(rows)
    acc["priority_score"] = (acc["priority_raw"].rank(pct=True) * 100).round(1)
    acc = acc.drop(columns=["priority_raw"]).sort_values("priority_score", ascending=False)

    os.makedirs(OUT, exist_ok=True)
    acc.to_csv(os.path.join(OUT, "accounts.csv"), index=False)
    pd.DataFrame(hist).to_csv(os.path.join(OUT, "payment_history.csv"), index=False)
    pd.DataFrame([dict(metric=m, value=round(float(v), 4), detail=d) for m, v, d in metrics]).to_csv(os.path.join(OUT, "model_metrics.csv"), index=False)
    print(acc["strategy"].value_counts().to_string())
    for m, v, d in metrics:
        print(f"{m:16s} {v:.4f}  {d}")


if __name__ == "__main__":
    main()
