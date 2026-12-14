import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getOrderedCandidateModels,
  getFastModelConfig,
  extractGeminiTextOrThrow,
  sendGeminiError,
  ServerLRUCache,
  deduplicateRequest,
} from '../geminiService.js';
import { getGlobalLanguageDirective } from '../languageDirectives.js';
import { ALLOWED_IMAGE_MIMES, validateBase64Payload } from '../utils/fileValidation.js';

export const farmerRouter = Router();

const farmerQueryCache = new ServerLRUCache<any>(250, 60 * 60 * 1000);

// Helper for Farmer Language Prompting
export function getFarmerLanguageInstruction(lang?: string): string {
  const baseDirective = getGlobalLanguageDirective(lang || 'ur');
  return `${baseDirective}
ADDITIONAL AGRICULTURAL INSTRUCTION:
- Speak in warm, respectful, practical terminology familiar to Pakistani farmers (zamindars/kisaan).
- Where technical agricultural terms, pesticide chemicals, or seed varieties are mentioned, include the common local Pakistani market name alongside in parentheses (e.g. "DAP / ڈی اے پی", "Urea / یوریا", "Kisan Card / کسان کارڈ", "Pesticide Spray / کیڑے مار اسپرے").
- Structure responses clearly with bullet points, actionable steps, and dosage warnings.`;
}

// 1. Farmer Assistant: Ask an Agricultural Question
farmerRouter.post('/api/farmer/ask', async (req: Request, res: Response) => {
  const { question: rawQ, query, crop, cropType, province, season, language = 'ur' } = req.body;
  const question = (typeof rawQ === 'string' && rawQ.trim()) || (typeof query === 'string' && query.trim()) || '';
  const effectiveCrop = crop || cropType || 'General / Multi-crop';
  if (!question) {
    return res.status(400).json({ error: 'Agricultural question is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agri Advisor (کسان مشیر), an expert agricultural scientist and field advisor for Pakistani farmers.
CORE ADVISORY PRINCIPLES:
1. Provide practical, clear, actionable agricultural guidance tailored to Pakistani agro-ecological zones (Indus plains, canal-fed areas, Barani rainfed tracts, arid/coastal, Northern hills).
2. Incorporate local farming practices and current season context (Rabi vs Kharif).
3. Emphasize integrated pest management (IPM), soil health, efficient water use (drip, laser leveling, alternate furrow irrigation), and safe chemical handling.
4. If recommending pesticides or fertilizers, provide general approved active ingredients and dosages with safety warnings.
5. Emphasize: "Consult your local Agriculture Extension Officer (محکمہ زراعت توسیع) or verified field specialist before large-scale pesticide applications."
${getFarmerLanguageInstruction(language)}`;

  const cacheKey = `farm_ask_${language}_${effectiveCrop}_${province || ''}_${season || ''}_${question.toLowerCase().slice(0, 200)}`;
  const cached = farmerQueryCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  const prompt = `Crop: ${effectiveCrop}\nProvince/Zone: ${province || 'Punjab / Sindh / KP / Balochistan'}\nSeason: ${season || 'Current Season'}\nFarmer Question: "${question}"`;

  try {
    const payload = await deduplicateRequest(cacheKey, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Farmer Ask',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
          });
        },
        22000
      );
      const answer = extractGeminiTextOrThrow(response, 'Agricultural question', usedModel);
      return { answer, guidance: answer, advice: answer, text: answer };
    });
    farmerQueryCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('Farmer Ask Error:', err?.message || err);
    return sendGeminiError(res, err, 'Agricultural question');
  }
});

// 2. Farmer Assistant: Disease & Crop Health Analysis (Text or Image)
farmerRouter.post('/api/farmer/disease-analysis', async (req: Request, res: Response) => {
  const { symptoms, imageBase64, mimeType, crop, plantPart, language = 'ur' } = req.body;
  if (!symptoms && !imageBase64) {
    return res.status(400).json({ error: 'Please provide symptom details or upload a crop photo.' });
  }

  let validatedImage: { cleanBase64: string; mimeType: string } | null = null;
  if (imageBase64) {
    const check = validateBase64Payload(imageBase64, mimeType || 'image/jpeg', ALLOWED_IMAGE_MIMES);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    validatedImage = { cleanBase64: check.cleanBase64, mimeType: check.mimeType };
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Crop Disease & Plant Pathology Specialist for Pakistan.
CORE DIAGNOSTIC PRINCIPLES:
1. Carefully inspect the crop symptoms (discoloration, spots, wilting, curling, rust, smut, blight, chewing marks, whitefly honey-dew, stunting).
2. Identify likely disease or pest candidate(s) common in Pakistan without guessing certainty if visual evidence is inconclusive.
3. If an image is provided: Examine leaf, stem, or fruit visually. If blurry, poorly lit, or not a plant, honestly explain the limitation.
4. Provide structured practical treatment steps (cultural/mechanical, biological/organic, approved chemical active ingredients with safety precautions).
5. Conclude with:
"> Reminder: Verify severe infestations with your local district Agriculture Extension officer (زراعت توسیع) before mass chemical spraying."
${getFarmerLanguageInstruction(language)}`;

  try {
    let contents: any;
    if (validatedImage) {
      contents = [
        {
          inlineData: {
            mimeType: validatedImage.mimeType,
            data: validatedImage.cleanBase64,
          },
        },
        {
          text: `Crop: ${crop || 'Not specified'}\nAffected Part: ${plantPart || 'Leaves / Whole Plant'}\nFarmer Description: "${symptoms || 'Please identify visible disease or pest indicators on this plant and outline safe management options.'}"`,
        },
      ];
    } else {
      contents = `Crop: ${crop || 'Not specified'}\nAffected Part: ${plantPart || 'Leaves / Whole Plant'}\nFarmer Symptom Description:\n"""\n${symptoms}\n"""`;
    }

    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Disease Analysis',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      26000
    );
    const analysis = extractGeminiTextOrThrow(response, 'Crop disease analysis', usedModel);
    return res.json({ analysis, guidance: analysis, advice: analysis, text: analysis });
  } catch (err: any) {
    console.error('Farmer Disease Analysis Error:', err?.message || err);
    return sendGeminiError(res, err, 'Crop disease analysis');
  }
});

// 3. Farmer Assistant: Crop Care Guide
farmerRouter.post('/api/farmer/crop-care', async (req: Request, res: Response) => {
  const { crop, stage, province, soilType, language = 'ur' } = req.body;
  if (!crop || typeof crop !== 'string') {
    return res.status(400).json({ error: 'Crop name is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agronomy Specialist for Pakistani crops.
Produce a comprehensive, step-by-step crop care guide for the specified growth stage:
1. **Stage Overview**: What the plant is doing at this stage (e.g. Germination, Tillering, Vegetative, Flowering/Booting, Grain Filling, Maturity/Harvest).
2. **Irrigation Schedule**: Water requirements, sensitive critical periods (e.g. crown root initiation in wheat, flowering in cotton), canal vs tube-well considerations.
3. **Nutrient Management**: Recommended fertilizer split doses for this stage (Urea, DAP, Potash, Zinc, Boron).
4. **Weed & Pest Watch**: Crucial weeds or pests to scout for right now.
5. **Weather Hazards**: Protection against high winds, heat spells, frost, or waterlogging.
${getFarmerLanguageInstruction(language)}`;

  const prompt = `Crop: ${crop}\nGrowth Stage: ${stage || 'Full Season Overview'}\nProvince: ${province || 'Punjab / Sindh / KP / Balochistan'}\nSoil Type: ${soilType || 'Loam / Sandy Loam'}`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Crop Care',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      24000
    );
    const careGuide = extractGeminiTextOrThrow(response, 'Crop care guide', usedModel);
    return res.json({ careGuide });
  } catch (err: any) {
    console.error('Crop Care Error:', err?.message || err);
    return sendGeminiError(res, err, 'Crop care guide');
  }
});

// 4. Farmer Assistant: Pest Information
farmerRouter.post('/api/farmer/pest-info', async (req: Request, res: Response) => {
  const { pestName, crop, language = 'ur' } = req.body;
  if (!pestName || typeof pestName !== 'string') {
    return res.status(400).json({ error: 'Pest name is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agricultural Entomologist for Pakistani field and horticultural crops.
Provide a clear pest management profile:
1. **Identification**: How to recognize the pest (nymph, adult, damage pattern on leaves/bolls/roots).
2. **Economic Threshold Level (ETL)**: When spraying is actually warranted vs when natural predators can handle it.
3. **Cultural & Mechanical Control**: Light traps, yellow sticky cards, pheromone traps, removing alternate weed hosts.
4. **Chemical Control**: Recommended safe chemical options, effective spray timing (early morning or late evening), and resistance management (rotating chemistries).
5. **Safety Measures**: Operator safety during spraying.
${getFarmerLanguageInstruction(language)}`;

  const cacheKey = `farm_pest_${language}_${crop || ''}_${pestName.trim().toLowerCase().slice(0, 160)}`;
  const cached = farmerQueryCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  const prompt = `Pest: "${pestName}"\nAffected Crop: "${crop || 'General'}"`;

  try {
    const payload = await deduplicateRequest(cacheKey, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Farmer Pest Info',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
          });
        },
        24000
      );
      const pestInfo = extractGeminiTextOrThrow(response, 'Pest information', usedModel);
      return { pestInfo };
    });
    farmerQueryCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('Pest Info Error:', err?.message || err);
    return sendGeminiError(res, err, 'Pest information');
  }
});

// 5. Farmer Assistant: Fertilizer Calculator & Guidance
farmerRouter.post('/api/farmer/fertilizer', async (req: Request, res: Response) => {
  const { crop, acreage = 1, soilType, previousCrop, budget, language = 'ur' } = req.body;
  if (!crop || typeof crop !== 'string') {
    return res.status(400).json({ error: 'Crop name is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Soil Fertility & Fertilizer Specialist for Pakistan.
Calculate and explain a balanced fertilizer plan for the given acreage in Pakistan:
1. **Estimated Bag Count per Acre**:
   - DAP (50 kg bags) at sowing
   - Urea (50 kg bags) split into recommended timings (1st water, 2nd water)
   - Potash (SOP / MOP) for disease resistance and grain size
   - Micronutrients (Zinc Sulphate 33% or 21%, Boron)
2. **Timing of Application**: Exact growth stage for each application.
3. **Efficiency Advice**: How to prevent nitrogen volatilization/loss (irrigation immediately after broadcast, deep banding of phosphorus).
4. **Organic & Bio-fertilizer Integration**: Farmyard manure (FYM), green manuring, humic acid to reduce synthetic costs.
5. Approximate market guidance (noting prices fluctuate per season).
${getFarmerLanguageInstruction(language)}`;

  const prompt = `Crop: ${crop}\nTotal Area: ${acreage} Acre(s)\nSoil Type: ${soilType || 'Medium Loam'}\nPrevious Crop: ${previousCrop || 'Fallow / Wheat'}\nBudget Consideration: ${budget || 'Standard'}`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Fertilizer',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      24000
    );
    const plan = extractGeminiTextOrThrow(response, 'Fertilizer plan', usedModel);
    return res.json({ plan });
  } catch (err: any) {
    console.error('Fertilizer Error:', err?.message || err);
    return sendGeminiError(res, err, 'Fertilizer plan');
  }
});

// 6. Farmer Assistant: Weather-based Farm Guidance
farmerRouter.post('/api/farmer/weather-guidance', async (req: Request, res: Response) => {
  const { city, crop, forecastNotes, language = 'ur' } = req.body;
  if (!city || typeof city !== 'string') {
    return res.status(400).json({ error: 'City or district is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agro-Meteorology Specialist for Pakistan.
Provide actionable farm operations advice based on current seasonal patterns and weather considerations:
1. **Irrigation Advisory**: Whether to irrigate or hold back based on rain / canal roster.
2. **Spraying Conditions**: Wind speed guidelines (do not spray if wind > 10-12 km/h), rain wash-off warnings.
3. **Harvesting & Post-Harvest Drying**: Safe threshing and storage precautions (protecting grain from moisture to avoid aflatoxin).
4. **Extreme Weather Preparedness**: Heatwaves (Hawa-e-Loo), frost (Pala) in winter, localized hail or waterlogging.
${getFarmerLanguageInstruction(language)}`;

  const prompt = `District/City: ${city}\nCrop of Interest: ${crop || 'Major Crops in District'}\nReported Conditions: "${forecastNotes || 'General seasonal forecast'}"`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Weather',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      22000
    );
    const guidance = extractGeminiTextOrThrow(response, 'Weather guidance', usedModel);
    return res.json({ guidance });
  } catch (err: any) {
    console.error('Weather Guidance Error:', err?.message || err);
    return sendGeminiError(res, err, 'Weather guidance');
  }
});

// 7. Farmer Assistant: Government Schemes & Subsidies
farmerRouter.post('/api/farmer/schemes', async (req: Request, res: Response) => {
  const { province, query, language = 'ur' } = req.body;

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agri-Finance & Public Schemes Specialist for Pakistani farmers.
Provide verified educational details about government farmer initiatives and subsidies in Pakistan:
1. **Key Active Programs**:
   - Punjab Kisan Card / Chief Minister Kisan Card (interest-free production loans up to Rs 150,000 via digital wallet)
   - Green Tractor Scheme (subsidized tractors)
   - Solar Tube-well Conversion Programs (subsidy models)
   - Certified Seed & Fertilizer Subsidies (scratch card schemes via 8070 / Agriculture departments)
   - Sindh Hari Card / Farmers Welfare initiatives
   - ZTBL (Zarai Taraqiati Bank Limited) Agricultural Credit & passbook loans
2. **Eligibility Criteria**: Land ownership (fard) vs tenant (muzara) verification, CNIC registration in Land Records.
3. **Application Steps**: Where to register (Khidmat Markaz, Agriculture Extension Office, online portals).
4. **Fraud Alert**: Warn farmers NEVER to pay private middle-men or fake agents for government subsidies.
${getFarmerLanguageInstruction(language)}`;

  const cacheKey = `farm_sch_${language}_${province || ''}_${String(query || '').toLowerCase().slice(0, 180)}`;
  const cached = farmerQueryCache.get(cacheKey);
  if (cached) {
    res.setHeader('X-Cache-Status', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  const prompt = `Province: ${province || 'Punjab / Sindh / KP / Balochistan'}\nSpecific Question: "${query || 'Overview of current official agricultural subsidies and Kisan Card'}"`;

  try {
    const payload = await deduplicateRequest(cacheKey, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Farmer Schemes',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
          });
        },
        24000
      );
      const schemesInfo = extractGeminiTextOrThrow(response, 'Farmer schemes lookup', usedModel);
      return { schemesInfo };
    });
    farmerQueryCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('Schemes Error:', err?.message || err);
    return sendGeminiError(res, err, 'Farmer schemes lookup');
  }
});

// 8. Farmer Assistant: Mandi & Market Intelligence
farmerRouter.post('/api/farmer/market-info', async (req: Request, res: Response) => {
  const { crop, mandi, province, language = 'ur' } = req.body;
  if (!crop || typeof crop !== 'string') {
    return res.status(400).json({ error: 'Crop name is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agricultural Economics & Mandi Specialist for Pakistan.
Provide market intelligence and value-realization guidance:
1. **Pricing Factors**: How moisture content, impurities/foreign matter, grain color, and grading determine price per Maund (40 kg).
2. **Government Support Price**: Mention official support price mechanisms (e.g. Wheat minimum support price, Sugarcane indicative price) where set by federal/provincial governments.
3. **Mandi Operations**: Understanding Arthi / commission agents, toll taxes, official market committee rates (Qeemat Punjab app / market committee boards).
4. **Post-Harvest Storage Strategy**: When to sell immediately vs when hermetic bags/silos make economic sense.
5. **Direct Selling Opportunities**: Selling directly to flour mills, ginners, or modern retail to bypass middle-man margins.
${getFarmerLanguageInstruction(language)}`;

  const prompt = `Crop: ${crop}\nMandi / District: ${mandi || 'Major Punjab / Sindh grain markets'}\nProvince: ${province || 'Pakistan'}`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Mandi',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      22000
    );
    const marketGuidance = extractGeminiTextOrThrow(response, 'Mandi market guidance', usedModel);
    return res.json({ marketGuidance });
  } catch (err: any) {
    console.error('Mandi Error:', err?.message || err);
    return sendGeminiError(res, err, 'Mandi market guidance');
  }
});

// Backward-compatible query endpoint
farmerRouter.post('/api/farmer/advisory', async (req: Request, res: Response) => {
  const { query, language = 'ur' } = req.body;
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'Advisory query is required.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

  const systemInstruction = `You are the PakLingo Agri Advisor (کسان مشیر), providing expert farming and agricultural advice for Pakistani farmers.
Provide actionable guidance on crops (wheat, cotton, rice, sugarcane, maize, vegetables), seasonal care, fertilizers, integrated pest management, and water conservation in Pakistan.
${getFarmerLanguageInstruction(language)}`;

  const prompt = `Farmer Question: "${query}"`;

  try {
    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Farmer Advisory',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: getFastModelConfig(modelName, { systemInstruction, abortSignal: signal }),
        });
      },
      22000
    );
    const advice = extractGeminiTextOrThrow(response, 'Farming advisory', usedModel);
    return res.json({ advice });
  } catch (err: any) {
    console.error('Farmer Advisory Error:', err?.message || err);
    return sendGeminiError(res, err, 'Farming advisory');
  }
});

