
import { GoogleGenAI, Type } from "@google/genai";

// Always use the apiKey from process.env.API_KEY in a named parameter object
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export async function generateWordsForTheme(theme: string): Promise<string[]> {
  // Use gemini-3-flash-preview for simple text generation tasks
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Generate a list of 8 simple, distinct, and easy-to-say words related to the theme: "${theme}".`,
    config: {
      temperature: 0.7,
      // Recommended: Use JSON response with schema for structured output
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.STRING
        }
      }
    }
  });

  try {
    // Access .text property directly and trim it before parsing
    const jsonStr = response.text?.trim() || '[]';
    const words = JSON.parse(jsonStr);
    return Array.isArray(words) ? words.slice(0, 8) : [];
  } catch (error) {
    console.error("Error generating words:", error);
    return [];
  }
}

export async function suggestThemes(): Promise<string[]> {
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: "Suggest 5 fun and simple themes for a kids' word game. Examples: Fruits, Animals, Colors, Sports, Transportation.",
    config: {
      temperature: 0.9,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.STRING
        }
      }
    }
  });

  try {
    const jsonStr = response.text?.trim() || '[]';
    const themes = JSON.parse(jsonStr);
    return Array.isArray(themes) ? themes.slice(0, 5) : [];
  } catch (error) {
    console.error("Error suggesting themes:", error);
    return [];
  }
}
