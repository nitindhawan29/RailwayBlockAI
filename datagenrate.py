import pandas as pd
import numpy as np
from datetime import datetime, timedelta
import random

# Ensure reproducible generation
np.random.seed(42)
random.seed(42)

# ==========================================
# 1. TOPOLOGY: 50 Real Stations (Dataset B)
# ==========================================
# Featuring NCR, WCR, and CR trunk routes
stations = [
    ('NDLS', 'New Delhi'), ('NZM', 'Hazrat Nizamuddin'), ('FDB', 'Faridabad'), 
    ('MTJ', 'Mathura Jn'), ('AGC', 'Agra Cantt'), ('DHO', 'Dholpur'), 
    ('MRA', 'Morena'), ('GWL', 'Gwalior'), ('DBA', 'Dabra'), 
    ('DAA', 'Datia'), ('VGLJ', 'Jhansi'), ('BINA', 'Bina Jn'), 
    ('BAQ', 'Ganj Basoda'), ('BHS', 'Vidisha'), ('SHRN', 'Sant Hirdaram Nagar'), 
    ('BPL', 'Bhopal Jn'), ('RKMP', 'Rani Kamalapati'), ('NDPM', 'Narmadapuram'), 
    ('ET', 'Itarsi Jn'), ('HD', 'Harda'), ('KNW', 'Khandwa'), 
    ('BAU', 'Burhanpur'), ('BSL', 'Bhusaval Jn'), ('JL', 'Jalgaon'), 
    ('MMR', 'Manmad Jn'), ('NK', 'Nashik Road'), ('IGP', 'Igatpuri'), 
    ('KYN', 'Kalyan Jn'), ('TNA', 'Thane'), ('DR', 'Dadar'), 
    ('CSMT', 'Mumbai CSMT'), ('LTT', 'Lokmanya Tilak Terminus'), 
    ('KOTA', 'Kota Jn'), ('SWM', 'Sawai Madhopur'), ('BTE', 'Bharatpur'), 
    ('RTM', 'Ratlam Jn'), ('UJN', 'Ujjain Jn'), ('INDB', 'Indore Jn'), 
    ('NAD', 'Nagda Jn'), ('GDA', 'Godhra Jn'), ('BRC', 'Vadodara Jn'), 
    ('BH', 'Bharuch Jn'), ('ST', 'Surat'), ('NVS', 'Navsari'), 
    ('BL', 'Valsad'), ('VAPI', 'Vapi'), ('BVI', 'Borivali'), 
    ('BCT', 'Mumbai Central'), ('PUNE', 'Pune Jn'), ('LNL', 'Lonavala')
]
df_stations = pd.DataFrame(stations, columns=['station_code', 'station_name'])

# Create 49 sections connecting the network
sections = []
for i in range(len(stations) - 1):
    sections.append({
        'section_id': f"SEC_{stations[i][0]}_{stations[i+1][0]}",
        'from_station': stations[i][0],
        'to_station': stations[i+1][0],
        'line_type': random.choice(['Double', 'Multiple']),
        'electrified': 'Yes',
        'length_km': round(random.uniform(15, 120), 1)
    })
df_sections = pd.DataFrame(sections)
section_ids = df_sections['section_id'].tolist()

# ==========================================
# 2. MAINTENANCE DEMAND: TMS, SMMS, TDMS (10,000 rows each)
# ==========================================
base_date = datetime.now()
severities = ['Low', 'Medium', 'High', 'Critical']
severity_weights = [0.5, 0.3, 0.15, 0.05]

def generate_maintenance_data(dept, count, work_types, prefix):
    data = []
    for i in range(count):
        severity = random.choices(severities, weights=severity_weights)[0]
        
        # ML Logic: Severe defects are highly overdue and need longer blocks
        if severity in ['High', 'Critical']:
            overdue = random.randint(1, 30)
            duration = random.randint(90, 240)
        else:
            overdue = random.randint(-20, 0)
            duration = random.randint(30, 90)
            
        row = {
            'task_id': f"{prefix}_{10000+i}",
            'asset_id': f"AST_{prefix}_{random.randint(100, 999)}",
            'section_id': random.choice(section_ids),
            'work_type': random.choice(work_types),
            'defect_severity': severity,
            'due_date': (base_date - timedelta(days=overdue)).strftime('%Y-%m-%d'),
            'overdue_days': max(0, overdue),
            'estimated_duration_min': duration
        }
        
        # Add department-specific constraints
        if prefix == 'TMS':
            row['machine_required'] = random.choice(['None', 'Tamping Machine', 'BCM'])
        elif prefix == 'SMMS':
            row['disconnection_req'] = 'Yes' if severity in ['High', 'Critical'] else 'No'
        elif prefix == 'TDMS':
            row['power_block_req'] = 'Yes'
            row['tower_wagon_req'] = random.choice(['Yes', 'No'])
            
        data.append(row)
    return pd.DataFrame(data)

df_tms = generate_maintenance_data('Engineering', 10000, ['Track tamping', 'Rail renewal', 'Weld repair', 'USFD testing'], 'TMS')
df_smms = generate_maintenance_data('S&T', 10000, ['Point machine overhaul', 'Signal relay test', 'Track circuit fix'], 'SMMS')
df_tdms = generate_maintenance_data('TRD', 10000, ['OHE adjustment', 'Insulator cleaning', 'Cantilever repair'], 'TDMS')

# ==========================================
# 3. TRAIN PATHS & FORECASTS (10,000 rows each)
# ==========================================
def generate_traffic(count, t_class):
    data = []
    for i in range(count):
        entry_hour = random.randint(0, 23)
        entry_min = random.randint(0, 59)
        occupancy = random.randint(30, 150) # Freight takes longer to clear a section
        if t_class == 'Freight':
            occupancy += random.randint(20, 60)
            
        data.append({
            'train_id': f"{'PASS' if t_class == 'Passenger' else 'FRT'}_{10000+i}",
            'train_class': t_class,
            'section_id': random.choice(section_ids),
            'entry_time': f"{entry_hour:02d}:{entry_min:02d}",
            'occupancy_duration_min': occupancy,
            'expected_exit_time': f"{(entry_hour + (entry_min + occupancy)//60)%24:02d}:{(entry_min + occupancy)%60:02d}"
        })
    return pd.DataFrame(data)

df_trains = generate_traffic(10000, 'Passenger')
df_goods = generate_traffic(10000, 'Freight')

# ==========================================
# 4. HISTORICAL BLOCKS (10,000 rows for ML training)
# ==========================================
history = []
for i in range(10000):
    req_dur = random.randint(45, 240)
    complexity = req_dur > 120 
    
    # ML Target Logic: Overruns happen on complex jobs
    if complexity and random.random() > 0.45:
        actual_dur = req_dur + random.randint(20, 90)
        overrun = 1
    else:
        actual_dur = req_dur - random.randint(0, 15)
        overrun = 0
        
    prev_condition_poor = random.random() > 0.75
    failed_30_days = 1 if (prev_condition_poor and random.random() > 0.25) else 0

    history.append({
        'block_id': f"BLK_{50000+i}",
        'department': random.choice(['Engineering', 'S&T', 'TRD']),
        'section_id': random.choice(section_ids),
        'requested_duration_min': req_dur,
        'actual_duration_min': actual_dur,
        'block_overrun': overrun, 
        'overrun_reason': random.choice(['Equipment failure', 'Late start', 'Resource delay']) if overrun else 'None',
        'previous_condition_poor': int(prev_condition_poor),
        'asset_failed_within_30_days': failed_30_days, 
        'trains_affected': random.randint(1, 6) if overrun else 0
    })
df_history = pd.DataFrame(history)

# ==========================================
# 5. RESOURCES (10,000 constraints)
# ==========================================
resources = []
for i in range(10000):
    resources.append({
        'resource_id': f"RES_{10000+i}",
        'resource_type': random.choice(['Maintenance Crew', 'Tamping Machine', 'Tower Wagon', 'BCM']),
        'base_station': random.choice(df_stations['station_code']),
        'availability_status': random.choices(['Available', 'Under Maintenance', 'In Use'], weights=[0.8, 0.1, 0.1])[0]
    })
df_resources = pd.DataFrame(resources)

# ==========================================
# EXPORT ALL TO CSV
# ==========================================
df_stations.to_csv('stations.csv', index=False)
df_sections.to_csv('sections.csv', index=False)
df_tms.to_csv('tms.csv', index=False)
df_smms.to_csv('smms.csv', index=False)
df_tdms.to_csv('tdms.csv', index=False)
df_trains.to_csv('trains.csv', index=False)
df_goods.to_csv('goods_forecast.csv', index=False)
df_history.to_csv('historical_blocks.csv', index=False)
df_resources.to_csv('resources.csv', index=False)

print("✅ Phase 2 datasets generated: 50 stations and 10,000 rows per operational file.")