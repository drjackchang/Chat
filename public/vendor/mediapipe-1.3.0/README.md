MediaPipe Tasks Vision 1.3.0（Apache-2.0，見 LICENSE）與 Interactive Segmenter「magic_touch」模型。
用在「照片做貼圖 → 去背」，全部在使用者的裝置上執行，照片不會上傳。
更新：npm pack @mediapipe/tasks-vision，複製 vision_bundle.mjs 與 wasm/vision_wasm_internal.*；
模型：https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/latest/magic_touch.tflite
換版本時請改資料夾名稱（瀏覽器會長期快取 /vendor/ 底下的檔案）。
