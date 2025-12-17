import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ScrollView } from 'react-native';
import { Accelerometer, Gyroscope } from 'expo-sensors';

const WINDOW_SIZE = 50; // Кількість вимірювань для одного жесту
const GESTURES = {
  UP_DOWN: 'Махання вгору-вниз',
  LEFT_RIGHT: 'Махання вліво-вправо',
  CLOCKWISE: 'Коло за годинниковою',
  COUNTER_CLOCKWISE: 'Коло проти годинникової',
  REST: 'Спокій'
};

export default function App() {
  const [mode, setMode] = useState('menu'); // menu, collect, predict
  const [currentGesture, setCurrentGesture] = useState('');
  const [trainingData, setTrainingData] = useState({});
  const [sensorData, setSensorData] = useState([]);
  const [prediction, setPrediction] = useState(null);
  const [confidence, setConfidence] = useState(0);
  const [collectCount, setCollectCount] = useState(0);
  const [isCollecting, setIsCollecting] = useState(false);
  
  const accelerometerSubscription = useRef(null);
  const gyroscopeSubscription = useRef(null);
  const sensorBuffer = useRef([]);

  // Ініціалізація сенсорів
  useEffect(() => {
    Accelerometer.setUpdateInterval(50); // 20 Hz
    Gyroscope.setUpdateInterval(50);
    
    return () => {
      stopSensors();
    };
  }, []);

  const startSensors = () => {
    sensorBuffer.current = [];
    
    accelerometerSubscription.current = Accelerometer.addListener(accelerometerData => {
      gyroscopeSubscription.current = Gyroscope.addListener(gyroData => {
        const dataPoint = {
          ax: accelerometerData.x,
          ay: accelerometerData.y,
          az: accelerometerData.z,
          gx: gyroData.x,
          gy: gyroData.y,
          gz: gyroData.z,
          timestamp: Date.now()
        };
        
        sensorBuffer.current.push(dataPoint);
        setSensorData([...sensorBuffer.current]);
        
        if (mode === 'predict' && sensorBuffer.current.length >= WINDOW_SIZE) {
          const window = sensorBuffer.current.slice(-WINDOW_SIZE);
          predictGesture(window);
          sensorBuffer.current = sensorBuffer.current.slice(-WINDOW_SIZE/2); // Overlap
        }
      });
    });
  };

  const stopSensors = () => {
    accelerometerSubscription.current?.remove();
    gyroscopeSubscription.current?.remove();
    accelerometerSubscription.current = null;
    gyroscopeSubscription.current = null;
  };

  // Збір даних для навчання
  const startCollecting = (gesture) => {
    setCurrentGesture(gesture);
    setMode('collect');
    setIsCollecting(true);
    sensorBuffer.current = [];
    startSensors();
  };

  const saveCollectedData = () => {
    if (sensorBuffer.current.length < WINDOW_SIZE) {
      alert('Недостатньо даних! Виконайте жест довше.');
      return;
    }

    const windows = [];
    for (let i = 0; i <= sensorBuffer.current.length - WINDOW_SIZE; i += WINDOW_SIZE/2) {
      windows.push(sensorBuffer.current.slice(i, i + WINDOW_SIZE));
    }

    setTrainingData(prev => ({
      ...prev,
      [currentGesture]: [...(prev[currentGesture] || []), ...windows]
    }));

    const newCount = (trainingData[currentGesture]?.length || 0) + windows.length;
    setCollectCount(newCount);
    
    stopSensors();
    setIsCollecting(false);
    alert(`Збережено ${windows.length} вікон даних для жесту "${GESTURES[currentGesture]}". Всього: ${newCount}`);
  };

  const cancelCollecting = () => {
    stopSensors();
    setIsCollecting(false);
    setMode('menu');
    sensorBuffer.current = [];
  };

  // Витяг ознак з вікна даних
  const extractFeatures = (window) => {
    const features = [];
    
    // Статистичні ознаки для кожної осі
    ['ax', 'ay', 'az', 'gx', 'gy', 'gz'].forEach(axis => {
      const values = window.map(d => d[axis]);
      
      // Середнє
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      features.push(mean);
      
      // Стандартне відхилення
      const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
      features.push(Math.sqrt(variance));
      
      // Мінімум та максимум
      features.push(Math.min(...values));
      features.push(Math.max(...values));
      
      // Діапазон
      features.push(Math.max(...values) - Math.min(...values));
    });
    
    // Магнітуда прискорення
    const magnitudes = window.map(d => 
      Math.sqrt(d.ax * d.ax + d.ay * d.ay + d.az * d.az)
    );
    const meanMag = magnitudes.reduce((a, b) => a + b, 0) / magnitudes.length;
    features.push(meanMag);
    
    return features;
  };

  // KNN класифікація
  const predictGesture = (window) => {
    const gestures = Object.keys(trainingData);
    if (gestures.length === 0) {
      setPrediction('Немає навчальних даних');
      return;
    }

    const testFeatures = extractFeatures(window);
    const k = 5; // Кількість сусідів
    const distances = [];

    gestures.forEach(gesture => {
      trainingData[gesture].forEach(trainWindow => {
        const trainFeatures = extractFeatures(trainWindow);
        const distance = euclideanDistance(testFeatures, trainFeatures);
        distances.push({ gesture, distance });
      });
    });

    // Сортування за відстанню
    distances.sort((a, b) => a.distance - b.distance);
    
    // Взяти k найближчих сусідів
    const neighbors = distances.slice(0, Math.min(k, distances.length));
    
    // Голосування
    const votes = {};
    neighbors.forEach(n => {
      votes[n.gesture] = (votes[n.gesture] || 0) + 1;
    });

    // Знайти жест з найбільшою кількістю голосів
    let maxVotes = 0;
    let predictedGesture = '';
    Object.keys(votes).forEach(gesture => {
      if (votes[gesture] > maxVotes) {
        maxVotes = votes[gesture];
        predictedGesture = gesture;
      }
    });

    const conf = (maxVotes / neighbors.length * 100).toFixed(1);
    setPrediction(GESTURES[predictedGesture]);
    setConfidence(conf);
  };

  // Евклідова відстань
  const euclideanDistance = (a, b) => {
    return Math.sqrt(
      a.reduce((sum, val, i) => sum + Math.pow(val - b[i], 2), 0)
    );
  };

  // Початок розпізнавання
  const startPrediction = () => {
    const totalSamples = Object.values(trainingData).reduce((sum, data) => sum + data.length, 0);
    if (totalSamples < 15) {
      alert('Зберіть більше даних для навчання! (мінімум 3-5 прикладів кожного жесту)');
      return;
    }
    
    setMode('predict');
    setPrediction('Виконуйте жести...');
    setConfidence(0);
    startSensors();
  };

  const stopPrediction = () => {
    stopSensors();
    setMode('menu');
    setPrediction(null);
    sensorBuffer.current = [];
  };

  const resetData = () => {
    setTrainingData({});
    setCollectCount(0);
    alert('Всі навчальні дані видалено');
  };

  // Інтерфейс
  if (mode === 'menu') {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Розпізнавання жестів</Text>
        <Text style={styles.subtitle}>KNN класифікатор</Text>
        
        <ScrollView style={styles.scrollView}>
          <Text style={styles.sectionTitle}>Збір даних для навчання:</Text>
          
          {Object.keys(GESTURES).map(key => (
            <View key={key} style={styles.gestureRow}>
              <TouchableOpacity 
                style={styles.button}
                onPress={() => startCollecting(key)}
              >
                <Text style={styles.buttonText}>{GESTURES[key]}</Text>
              </TouchableOpacity>
              <Text style={styles.counter}>
                {trainingData[key]?.length || 0} зразків
              </Text>
            </View>
          ))}

          <View style={styles.divider} />

          <TouchableOpacity 
            style={[styles.button, styles.predictButton]}
            onPress={startPrediction}
          >
            <Text style={styles.buttonText}>Почати розпізнавання</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.button, styles.resetButton]}
            onPress={resetData}
          >
            <Text style={styles.buttonText}>Скинути дані</Text>
          </TouchableOpacity>

          <View style={styles.stats}>
            <Text style={styles.statsText}>
              Всього зразків: {Object.values(trainingData).reduce((sum, data) => sum + data.length, 0)}
            </Text>
            <Text style={styles.statsText}>
              Класів з даними: {Object.keys(trainingData).filter(k => trainingData[k]?.length > 0).length}/5
            </Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (mode === 'collect') {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Збір даних</Text>
        <Text style={styles.gestureTitle}>{GESTURES[currentGesture]}</Text>
        
        <View style={styles.instructionBox}>
          <Text style={styles.instruction}>
            Виконайте жест {WINDOW_SIZE} разів{'\n'}
            Тримайте телефон у руці
          </Text>
        </View>

        <View style={styles.dataBox}>
          <Text style={styles.dataText}>
            Зібрано точок: {sensorBuffer.current.length}
          </Text>
          <Text style={styles.dataText}>
            Потрібно мінімум: {WINDOW_SIZE}
          </Text>
        </View>

        {sensorData.length > 0 && (
          <View style={styles.sensorBox}>
            <Text style={styles.sensorLabel}>Останні дані:</Text>
            <Text style={styles.sensorData}>
              Acc: {sensorData[sensorData.length-1]?.ax.toFixed(2)}, 
              {sensorData[sensorData.length-1]?.ay.toFixed(2)}, 
              {sensorData[sensorData.length-1]?.az.toFixed(2)}
            </Text>
            <Text style={styles.sensorData}>
              Gyro: {sensorData[sensorData.length-1]?.gx.toFixed(2)}, 
              {sensorData[sensorData.length-1]?.gy.toFixed(2)}, 
              {sensorData[sensorData.length-1]?.gz.toFixed(2)}
            </Text>
          </View>
        )}

        <TouchableOpacity 
          style={[styles.button, styles.saveButton]}
          onPress={saveCollectedData}
        >
          <Text style={styles.buttonText}>Зберегти дані</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={[styles.button, styles.cancelButton]}
          onPress={cancelCollecting}
        >
          <Text style={styles.buttonText}>Скасувати</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (mode === 'predict') {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Розпізнавання</Text>
        
        <View style={styles.predictionBox}>
          <Text style={styles.predictionLabel}>Розпізнаний жест:</Text>
          <Text style={styles.predictionText}>{prediction || 'Очікування...'}</Text>
          
          {confidence > 0 && (
            <>
              <Text style={styles.confidenceLabel}>Впевненість:</Text>
              <View style={styles.confidenceBar}>
                <View style={[styles.confidenceFill, { width: `${confidence}%` }]} />
              </View>
              <Text style={styles.confidenceText}>{confidence}%</Text>
            </>
          )}
        </View>

        <View style={styles.liveDataBox}>
          <Text style={styles.liveDataLabel}>Активних точок: {sensorBuffer.current.length}</Text>
        </View>

        <TouchableOpacity 
          style={[styles.button, styles.stopButton]}
          onPress={stopPrediction}
        >
          <Text style={styles.buttonText}>Зупинити</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1a1a2e',
    padding: 20,
    paddingTop: 60,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#eee',
    textAlign: 'center',
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 16,
    color: '#aaa',
    textAlign: 'center',
    marginBottom: 30,
  },
  scrollView: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 18,
    color: '#eee',
    marginBottom: 15,
    fontWeight: '600',
  },
  gestureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  button: {
    backgroundColor: '#0f3460',
    padding: 15,
    borderRadius: 10,
    flex: 1,
    marginRight: 10,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    textAlign: 'center',
    fontWeight: '600',
  },
  counter: {
    color: '#16db93',
    fontSize: 14,
    fontWeight: '600',
    minWidth: 80,
    textAlign: 'right',
  },
  divider: {
    height: 1,
    backgroundColor: '#333',
    marginVertical: 20,
  },
  predictButton: {
    backgroundColor: '#16db93',
    marginBottom: 10,
  },
  resetButton: {
    backgroundColor: '#e94560',
    marginBottom: 20,
  },
  stats: {
    backgroundColor: '#0f3460',
    padding: 15,
    borderRadius: 10,
    marginTop: 10,
  },
  statsText: {
    color: '#eee',
    fontSize: 14,
    marginBottom: 5,
  },
  gestureTitle: {
    fontSize: 24,
    color: '#16db93',
    textAlign: 'center',
    marginBottom: 20,
    fontWeight: 'bold',
  },
  instructionBox: {
    backgroundColor: '#0f3460',
    padding: 20,
    borderRadius: 10,
    marginBottom: 20,
  },
  instruction: {
    color: '#eee',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
  dataBox: {
    backgroundColor: '#0f3460',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
  },
  dataText: {
    color: '#16db93',
    fontSize: 16,
    marginBottom: 5,
  },
  sensorBox: {
    backgroundColor: '#0f3460',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
  },
  sensorLabel: {
    color: '#aaa',
    fontSize: 14,
    marginBottom: 10,
  },
  sensorData: {
    color: '#eee',
    fontSize: 12,
    fontFamily: 'monospace',
    marginBottom: 3,
  },
  saveButton: {
    backgroundColor: '#16db93',
    marginBottom: 10,
  },
  cancelButton: {
    backgroundColor: '#e94560',
  },
  predictionBox: {
    backgroundColor: '#0f3460',
    padding: 30,
    borderRadius: 15,
    marginBottom: 30,
    alignItems: 'center',
  },
  predictionLabel: {
    color: '#aaa',
    fontSize: 16,
    marginBottom: 10,
  },
  predictionText: {
    color: '#16db93',
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 20,
  },
  confidenceLabel: {
    color: '#aaa',
    fontSize: 14,
    marginTop: 10,
  },
  confidenceBar: {
    width: '100%',
    height: 20,
    backgroundColor: '#1a1a2e',
    borderRadius: 10,
    marginTop: 10,
    overflow: 'hidden',
  },
  confidenceFill: {
    height: '100%',
    backgroundColor: '#16db93',
  },
  confidenceText: {
    color: '#16db93',
    fontSize: 18,
    fontWeight: 'bold',
    marginTop: 10,
  },
  liveDataBox: {
    backgroundColor: '#0f3460',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
    alignItems: 'center',
  },
  liveDataLabel: {
    color: '#eee',
    fontSize: 14,
  },
  stopButton: {
    backgroundColor: '#e94560',
  },
});