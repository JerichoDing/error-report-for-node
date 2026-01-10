import * as zlib from 'zlib';
import { promisify } from 'util';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export interface CompressionConfig {
  threshold: number;
  level: number;
  enableEstimation: boolean;
  chunkSize?: number;
}

export interface CompressionStats {
  totalCompressions: number;
  totalDecompressions: number;
  totalBytesSaved: number;
  averageCompressionRatio: number;
  compressionTime: number;
}

/**
 * 压缩服务类，用于压缩错误数据以减少传输大小
 */
export class CompressionService {
  private config: CompressionConfig;
  private stats: CompressionStats = {
    totalCompressions: 0,
    totalDecompressions: 0,
    totalBytesSaved: 0,
    averageCompressionRatio: 0,
    compressionTime: 0,
  };

  /**
   * 创建压缩服务实例
   * @param config 压缩配置
   */
  constructor(config: Partial<CompressionConfig> = {}) {
    this.config = {
      threshold: 1024, // 1KB
      level: 6, // zlib 压缩级别 (1-9)
      enableEstimation: true,
      chunkSize: 16 * 1024, // 16KB 块大小，用于大数据
      ...config,
    };
  }

  /**
   * 判断是否应该压缩数据
   * @param data 要检查的数据
   * @returns 如果数据大小超过阈值则返回 true
   */
  shouldCompress(data: string | Buffer | any): boolean {
    const size = this.getDataSize(data);
    return size > this.config.threshold;
  }

  /**
   * 压缩数据
   * @param data 要压缩的数据（字符串或对象）
   * @returns Promise<string> 压缩后的 base64 编码字符串
   */
  async compress(data: string | any): Promise<string> {
    const startTime = Date.now();
    const inputData = typeof data === 'string' ? data : JSON.stringify(data);
    const originalSize = Buffer.byteLength(inputData, 'utf8');

    if (!this.shouldCompress(inputData)) {
      return inputData;
    }

    try {
      const compressed = await gzipAsync(inputData, {
        level: this.config.level,
        chunkSize: this.config.chunkSize,
      });

      const compressedSize = compressed.length;
      const compressionTime = Date.now() - startTime;

      // Update statistics
      this.updateCompressionStats(originalSize, compressedSize, compressionTime);

      // Return base64 encoded compressed data
      return compressed.toString('base64');
    } catch (error) {
      console.error('Compression failed:', error);
      // Return original data if compression fails
      return inputData;
    }
  }

  /**
   * 解压缩数据
   * @param compressedData base64 编码的压缩数据
   * @returns Promise<string> 解压缩后的字符串
   */
  async decompress(compressedData: string): Promise<string> {
    const startTime = Date.now();

    try {
      const buffer = Buffer.from(compressedData, 'base64');
      const decompressed = await gunzipAsync(buffer);
      
      const decompressionTime = Date.now() - startTime;
      this.stats.totalDecompressions++;
      
      console.log(`Decompression completed in ${decompressionTime}ms`);
      
      return decompressed.toString('utf8');
    } catch (error) {
      console.error('Decompression failed:', error);
      throw new Error(`Failed to decompress data: ${(error as Error).message}`);
    }
  }

  /**
   * 压缩对象
   * @param obj 要压缩的对象
   * @returns Promise 包含压缩数据、原始大小、压缩后大小和压缩比的对象
   */
  async compressObject(obj: any): Promise<{
    compressed: string;
    originalSize: number;
    compressedSize: number;
    ratio: number;
  }> {
    const jsonString = JSON.stringify(obj);
    const originalSize = Buffer.byteLength(jsonString, 'utf8');
    
    const compressed = await this.compress(jsonString);
    const compressedSize = Buffer.byteLength(compressed, 'utf8');
    const ratio = originalSize > 0 ? compressedSize / originalSize : 1;

    return {
      compressed,
      originalSize,
      compressedSize,
      ratio,
    };
  }

  /**
   * 压缩批处理数据
   * @param items 要压缩的项目数组
   * @returns Promise 包含压缩数据、大小信息和项目数量的对象
   */
  async compressBatch<T>(items: T[]): Promise<{
    compressed: string;
    originalSize: number;
    compressedSize: number;
    ratio: number;
    itemCount: number;
  }> {
    const batchData = {
      items,
      timestamp: new Date().toISOString(),
      count: items.length,
    };

    const result = await this.compressObject(batchData);
    
    return {
      ...result,
      itemCount: items.length,
    };
  }

  /**
   * 估算压缩比
   * @param data 要估算的数据
   * @returns 估算的压缩比（0-1 之间）
   */
  estimateCompressionRatio(data: string | any): number {
    if (!this.config.enableEstimation) {
      return 0.7; // 默认估算值
    }

    const inputData = typeof data === 'string' ? data : JSON.stringify(data);
    const size = Buffer.byteLength(inputData, 'utf8');

    // 基于内容特征的简单启发式算法
    let estimatedRatio = 0.7; // 默认值

    // JSON 数据通常压缩效果较好
    if (inputData.includes('{') && inputData.includes('}')) {
      estimatedRatio = 0.5;
    }

    // 重复数据压缩效果更好
    const uniqueChars = new Set(inputData).size;
    const repetitionRatio = uniqueChars / inputData.length;
    estimatedRatio *= (0.5 + repetitionRatio * 0.5);

    // 较大的数据通常有更好的压缩比
    if (size > 10000) {
      estimatedRatio *= 0.8;
    }

    return Math.max(0.1, Math.min(1.0, estimatedRatio));
  }

  /**
   * 获取数据大小
   * @param data 要计算大小的数据
   * @returns 字节大小
   */
  private getDataSize(data: string | Buffer | any): number {
    if (Buffer.isBuffer(data)) {
      return data.length;
    }
    
    if (typeof data === 'string') {
      return Buffer.byteLength(data, 'utf8');
    }
    
    return Buffer.byteLength(JSON.stringify(data), 'utf8');
  }

  /**
   * 更新压缩统计信息
   * @param originalSize 原始大小（字节）
   * @param compressedSize 压缩后大小（字节）
   * @param compressionTime 压缩耗时（毫秒）
   */
  private updateCompressionStats(originalSize: number, compressedSize: number, compressionTime: number): void {
    const bytesSaved = originalSize - compressedSize;
    const ratio = originalSize > 0 ? compressedSize / originalSize : 1;

    this.stats.totalCompressions++;
    this.stats.totalBytesSaved += bytesSaved;
    this.stats.compressionTime += compressionTime;

    // Update average compression ratio
    const totalCompressions = this.stats.totalCompressions;
    if (totalCompressions === 1) {
      this.stats.averageCompressionRatio = ratio;
    } else {
      this.stats.averageCompressionRatio = (
        (this.stats.averageCompressionRatio * (totalCompressions - 1) + ratio) / totalCompressions
      );
    }

    console.log(`Compression: ${originalSize} -> ${compressedSize} bytes (${Math.round(ratio * 100)}% ratio) in ${compressionTime}ms`);
  }

  /**
   * 获取统计信息
   * @returns 压缩统计信息
   */
  getStats(): CompressionStats {
    return { ...this.stats };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      totalCompressions: 0,
      totalDecompressions: 0,
      totalBytesSaved: 0,
      averageCompressionRatio: 0,
      compressionTime: 0,
    };
  }

  /**
   * 更新配置
   * @param updates 配置更新项
   */
  updateConfig(updates: Partial<CompressionConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * 获取配置
   * @returns 当前配置的副本
   */
  getConfig(): CompressionConfig {
    return { ...this.config };
  }

  /**
   * 格式化字节大小为可读字符串
   * @param bytes 字节数
   * @returns 格式化后的字符串（如 "1.5 MB"）
   */
  formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * 使用示例数据测试压缩
   * @param sampleData 示例数据
   * @returns Promise 包含压缩结果和推荐阈值的对象
   */
  async testCompression(sampleData: any): Promise<{
    originalSize: string;
    compressedSize: string;
    ratio: number;
    compressionTime: number;
    recommendedThreshold: number;
  }> {
    const startTime = Date.now();
    const result = await this.compressObject(sampleData);
    const compressionTime = Date.now() - startTime;

    // Recommend threshold based on the compression effectiveness
    const recommendedThreshold = result.ratio > 0.8 ? this.config.threshold * 2 : this.config.threshold / 2;

    return {
      originalSize: this.formatBytes(result.originalSize),
      compressedSize: this.formatBytes(result.compressedSize),
      ratio: Math.round(result.ratio * 100) / 100,
      compressionTime,
      recommendedThreshold,
    };
  }
}