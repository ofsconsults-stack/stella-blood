//! The microphone and the speaker of a computer. Phones have their own, in `modules/stella-core` of the app.

use crate::{Volume, lock};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample};
use std::collections::VecDeque;
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Brings sound to 16,000 samples per second and one channel.
pub struct ToMono {
    rate: u32,
    phase: u32,
    sum: f32,
    count: u32,
    last: f32,
}

impl ToMono {
    pub fn new(rate: u32) -> ToMono {
        ToMono { rate: rate.max(1), phase: 0, sum: 0.0, count: 0, last: 0.0 }
    }

    pub fn add(&mut self, sample: f32, out: &mut Vec<f32>) {
        self.sum += sample;
        self.count += 1;
        self.phase += 16_000;
        while self.phase >= self.rate {
            self.phase -= self.rate;
            // The mean of all samples since the last one keeps high tones from sounding like low ones.
            if self.count > 0 {
                self.last = self.sum / self.count as f32;
            }
            out.push(self.last);
            (self.sum, self.count) = (0.0, 0);
        }
    }
}

fn problem(error: impl std::fmt::Display) -> String {
    format!("The microphone can't be used: {error}")
}

/// Sound comes until the returned value is dropped, which must happen on the same thread.
pub fn microphone(send: impl FnMut(Vec<f32>) + Send + 'static) -> Result<impl Sized, String> {
    let device = cpal::default_host().default_input_device().ok_or("There is no microphone. Connect one and try again.")?;
    let config = device.default_input_config().map_err(problem)?;
    fn open<T: SizedSample>(device: &cpal::Device, config: cpal::StreamConfig, mut send: impl FnMut(Vec<f32>) + Send + 'static) -> Result<cpal::Stream, String>
    where
        f32: FromSample<T>,
    {
        let channels = usize::from(config.channels).max(1);
        let mut mono = ToMono::new(config.sample_rate);
        let hear = move |data: &[T], _: &_| {
            let mut out = Vec::with_capacity(data.len() / channels);
            for frame in data.chunks(channels) {
                mono.add(frame.iter().map(|sample| f32::from_sample_(*sample)).sum::<f32>() / channels as f32, &mut out);
            }
            send(out);
        };
        // If the microphone goes away, no sound comes, and `listen` says so.
        device.build_input_stream(config, hear, |_| {}, None).map_err(problem)
    }
    let format = config.sample_format();
    let config = config.into();
    let stream = match format {
        SampleFormat::F32 => open::<f32>(&device, config, send),
        SampleFormat::I16 => open::<i16>(&device, config, send),
        SampleFormat::U16 => open::<u16>(&device, config, send),
        SampleFormat::I32 => open::<i32>(&device, config, send),
        SampleFormat::U8 => open::<u8>(&device, config, send),
        other => Err(problem(format!("it uses the format {other}"))),
    }?;
    stream.play().map_err(problem)?;
    Ok(stream)
}

#[derive(Default)]
struct Queue {
    samples: VecDeque<f32>,
    added: u64,
    played: u64,
    /// Changes when everything that waits is dropped.
    round: u64,
    open: bool,
}

/// Plays one piece after another.
#[derive(Default)]
pub struct Loudspeaker {
    queue: Arc<Mutex<Queue>>,
    pub volume: Volume,
}

impl Loudspeaker {
    /// Returns when it was played, or dropped.
    pub fn play(&self, samples: Vec<f32>) -> Result<(), String> {
        let (round, end) = {
            let mut queue = lock(&self.queue);
            queue.added += samples.len() as u64;
            queue.samples.extend(samples);
            if !queue.open {
                queue.open = true;
                let (told, opened) = channel();
                let (shared, volume) = (self.queue.clone(), self.volume.clone());
                std::thread::spawn(move || keep_open(&shared, volume, &told));
                let round = (queue.round, queue.added);
                drop(queue);
                if let Err(error) = opened.recv().unwrap_or_else(|_| Err("it stopped".into())) {
                    self.hush();
                    return Err(format!("The speaker can't be used: {error}"));
                }
                round
            } else {
                (queue.round, queue.added)
            }
        };
        loop {
            std::thread::sleep(Duration::from_millis(20));
            let queue = lock(&self.queue);
            if queue.round != round || queue.played >= end || !queue.open {
                return Ok(());
            }
        }
    }

    pub fn hush(&self) {
        let mut queue = lock(&self.queue);
        queue.round += 1;
        queue.samples.clear();
        queue.played = queue.added;
    }
}

/// The speaker closes when nothing was played for a second. A stream has to stay on its thread.
fn keep_open(queue: &Arc<Mutex<Queue>>, volume: Volume, told: &Sender<Result<(), String>>) {
    let stream = match output(queue.clone(), volume) {
        Ok(stream) => stream,
        Err(error) => {
            lock(queue).open = false;
            let _ = told.send(Err(error));
            return;
        }
    };
    let _ = told.send(Ok(()));
    let (mut last, mut quiet) = (0, 0);
    loop {
        std::thread::sleep(Duration::from_millis(100));
        let mut queue = lock(queue);
        // Also ends if the speaker went away, so that nobody waits for it.
        quiet = if queue.played == last { quiet + 1 } else { 0 };
        last = queue.played;
        if quiet >= 10 {
            queue.samples.clear();
            queue.open = false;
            break;
        }
    }
    drop(stream);
}

fn output(queue: Arc<Mutex<Queue>>, volume: Volume) -> Result<cpal::Stream, String> {
    let device = cpal::default_host().default_output_device().ok_or("there is none")?;
    let config = device.default_output_config().map_err(|error| error.to_string())?;
    fn open<T: SizedSample + FromSample<f32>>(device: &cpal::Device, config: cpal::StreamConfig, queue: Arc<Mutex<Queue>>, volume: Volume) -> Result<cpal::Stream, String> {
        let channels = usize::from(config.channels).max(1);
        let step = f64::from(crate::RATE) / f64::from(config.sample_rate.max(1));
        let (mut at, mut from, mut to) = (1.0, 0.0f32, 0.0f32);
        let play = move |data: &mut [T], _: &_| {
            let mut queue = lock(&queue);
            let loud = volume.get();
            for frame in data.chunks_mut(channels) {
                while at >= 1.0 {
                    from = to;
                    to = queue.samples.pop_front().inspect(|_| queue.played += 1).unwrap_or(0.0);
                    at -= 1.0;
                }
                let sample = (from + (to - from) * at as f32) * loud;
                at += step;
                frame.fill(T::from_sample_(sample.clamp(-1.0, 1.0)));
            }
        };
        device.build_output_stream(config, play, |_| {}, None).map_err(|error| error.to_string())
    }
    let format = config.sample_format();
    let config = config.into();
    let stream = match format {
        SampleFormat::F32 => open::<f32>(&device, config, queue, volume),
        SampleFormat::I16 => open::<i16>(&device, config, queue, volume),
        SampleFormat::U16 => open::<u16>(&device, config, queue, volume),
        SampleFormat::I32 => open::<i32>(&device, config, queue, volume),
        SampleFormat::U8 => open::<u8>(&device, config, queue, volume),
        other => Err(format!("it uses the format {other}")),
    }?;
    stream.play().map_err(|error| error.to_string())?;
    Ok(stream)
}
