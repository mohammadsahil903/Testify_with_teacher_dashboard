import pandas as pd
import pickle
import os
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report

# Load CSV
df = pd.read_csv("proctoring_dataset.csv")
X  = df.drop(columns=["label", "violation_type"])
y  = df["label"]

print(f"Data loaded: {len(df)} rows")

# Split
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

# Scale
scaler  = StandardScaler()
X_train = scaler.fit_transform(X_train)
X_test  = scaler.transform(X_test)

# Train
model = LogisticRegression(max_iter=500, class_weight="balanced")
model.fit(X_train, y_train)

# Evaluate
print(classification_report(y_test, model.predict(X_test)))

# Save
#os.makedirs("ml", exist_ok=True)
#pickle.dump(scaler, open("ml/scaler.pkl", "wb"))
#pickle.dump(model,  open("ml/model.pkl",  "wb"))

print("Model saved -> ml/model.pkl")
print("Scaler saved -> ml/scaler.pkl")