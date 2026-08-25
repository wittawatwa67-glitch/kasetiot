const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mqtt = require('mqtt');
const { createClient } = require('@supabase/supabase-js');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// ดึงค่าการเชื่อมต่อจาก Environment Variables
const PORT = process.env.PORT || 3000;
const MQTT_HOST = process.env.MQTT_HOST || "adfecdbbae714821bb0261c9dd6d63e4.s1.eu.hivemq.cloud";
const MQTT_PORT = process.env.MQTT_PORT || 8883;
const MQTT_USER = process.env.MQTT_USER || "OraBncK1D$lrY1iYgEdTcxQ@hdaGX6&2";
const MQTT_PASS = process.env.MQTT_PASS || "hivemq.webclient.1787655832745";
const SUPABASE_URL = process.env.SUPABASE_URL || "https://pmguwgahzqzxkvnkifjg.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_KEY || "sb_secret_JcyIB_i1woXHGuDP8-zcfQ_Xg0L11nt";

// สร้างตัวเชื่อมต่อ Supabase Database
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// เชื่อมต่อ HiveMQ Cloud ผ่าน MQTTS (TLS Port 8883)
const mqttClient = mqtt.connect(`mqtts://${MQTT_HOST}:${MQTT_PORT}`, {
  username: MQTT_USER,
  password: MQTT_PASS,
  rejectUnauthorized: false
});

mqttClient.on('connect', () => {
  console.log('✅ Connected to HiveMQ Cloud MQTT Broker');
  // Subscribe รอรับข้อมูลเซนเซอร์จาก ESP32 ทุกเครื่อง
  mqttClient.subscribe('kasetiot/+/telemetry', (err) => {
    if (!err) console.log('📡 Subscribed to topic: kasetiot/+/telemetry');
  });
});

mqttClient.on('error', (err) => {
  console.error('❌ MQTT Error:', err.message);
});

// เมื่อมีข้อมูลเซนเซอร์ส่งมาจาก ESP32
mqttClient.on('message', async (topic, message) => {
  try {
    const payload = JSON.parse(message.toString());
    const topicParts = topic.split('/');
    const serial = topicParts[1];

    console.log(`📥 Telemetry from [${serial}]:`, payload);

    // 1. ส่งค่า Real-time ไปที่หน้าเว็บ Dashboard ผ่าน Socket.IO
    io.emit('device_telemetry', { serial, ...payload });

    // 2. บันทึกค่าลงฐานข้อมูล Supabase เพื่อเอาไปทำกราฟย้อนหลัง
    if (payload.temperature !== undefined || payload.humidity !== undefined) {
      await supabase.from('sensor_logs').insert([{
        serial: serial,
        temperature: payload.temperature,
        humidity: payload.humidity
      }]);
    }

  } catch (err) {
    console.error('⚠️ Error processing telemetry:', err.message);
  }
});

// การเชื่อมต่อระหว่าง หน้าเว็บ <-> Server
io.on('connection', (socket) => {
  console.log('🔌 Web Client connected:', socket.id);

  // เมื่อผู้ใช้กดปุ่มเปิด/ปิด อุปกรณ์บนหน้าเว็บ
  socket.on('control_device', (data) => {
    const { serial, command } = data;
    console.log(`🕹️ Command to [${serial}]:`, command);

    // สั่งงานไปยัง ESP32 ผ่าน MQTT Topic Command
    const topic = `kasetiot/${serial}/command`;
    mqttClient.publish(topic, JSON.stringify(command));
  });

  socket.on('disconnect', () => {
    console.log('❌ Web Client disconnected:', socket.id);
  });
});

app.get('/', (req, res) => {
  res.send({ status: 'OK', message: 'KasetIoT Server Active' });
});

server.listen(PORT, () => {
  console.log(`🚀 KasetIoT Server running on port ${PORT}`);
});