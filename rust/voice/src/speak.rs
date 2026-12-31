use crate::english::English;
use rten::Model;
use rten_tensor::prelude::*;
use rten_tensor::{NdTensor, Tensor};
use std::path::Path;

/// Samples per second of what `Speaker` makes.
pub const RATE: u32 = 44_100;

/// tiny-tts, which speaks English.
pub struct Speaker {
    model: Model,
    english: English,
}

impl Speaker {
    pub fn open(folder: &Path) -> Result<Speaker, String> {
        let model = Model::load_file(folder.join("tinytts.onnx")).map_err(|error| format!("The voice can't be opened: {error}"))?;
        Ok(Speaker { model, english: English::open(folder)? })
    }

    /// Longer texts take more memory, so give it one sentence at a time.
    pub fn speak(&self, text: &str) -> Result<Vec<f32>, String> {
        let spoken = self.english.sounds(text);
        let n = spoken.sounds.len();
        // Only the two edges.
        if n <= 5 {
            return Ok(Vec::new());
        }
        let run = || -> Result<Vec<f32>, Box<dyn std::error::Error>> {
            let row = |values: Vec<i32>| NdTensor::from_data([1, n], values);
            let one = |value: f32| NdTensor::from_data([1], vec![value]);
            let id = |name| self.model.node_id(name);
            let [audio] = self.model.run_n(
                vec![
                    (id("x")?, row(spoken.sounds).into()),
                    (id("x_lengths")?, NdTensor::from_data([1], vec![n as i32]).into()),
                    (id("sid")?, NdTensor::from_data([1], vec![0i32]).into()),
                    (id("tone")?, row(spoken.tones).into()),
                    // 2 is English, and every other place is empty.
                    (id("language")?, row((0..n as i32).map(|i| i % 2 * 2).collect()).into()),
                    (id("bert")?, NdTensor::<f32, 3>::zeros([1, 1024, n]).into()),
                    (id("ja_bert")?, NdTensor::<f32, 3>::zeros([1, 768, n]).into()),
                    (id("noise_scale")?, one(0.667).into()),
                    (id("noise_scale_w")?, one(0.8).into()),
                    (id("length_scale")?, one(1.0).into()),
                ],
                [id("audio")?],
                None,
            )?;
            let audio: Tensor<f32> = audio.try_into()?;
            Ok(audio.iter().copied().collect())
        };
        run().map_err(|error| format!("The voice failed: {error}"))
    }
}
