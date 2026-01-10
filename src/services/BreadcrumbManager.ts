import { Breadcrumb } from '../types';

/**
 * 面包屑管理器类，用于管理错误追踪的面包屑记录
 */
export class BreadcrumbManager {
  private breadcrumbs: Breadcrumb[] = [];
  private maxBreadcrumbs: number;

  /**
   * 创建面包屑管理器实例
   * @param maxBreadcrumbs 最大面包屑数量，默认为 50
   */
  constructor(maxBreadcrumbs: number = 50) {
    this.maxBreadcrumbs = maxBreadcrumbs;
  }

  /**
   * 添加面包屑记录
   * @param breadcrumb 面包屑数据（不包含时间戳，会自动添加）
   */
  addBreadcrumb(breadcrumb: Omit<Breadcrumb, 'timestamp'>): void {
    const fullBreadcrumb: Breadcrumb = {
      ...breadcrumb,
      timestamp: new Date().toISOString(),
    };

    this.breadcrumbs.push(fullBreadcrumb);

    if (this.breadcrumbs.length > this.maxBreadcrumbs) {
      this.breadcrumbs.shift();
    }
  }

  /**
   * 获取所有面包屑记录
   * @returns 面包屑记录数组的副本
   */
  getBreadcrumbs(): Breadcrumb[] {
    return [...this.breadcrumbs];
  }

  /**
   * 清空所有面包屑记录
   */
  clear(): void {
    this.breadcrumbs = [];
  }

  /**
   * 添加 HTTP 请求面包屑
   * @param method HTTP 方法
   * @param url 请求 URL
   * @param statusCode 可选的 HTTP 状态码
   */
  addHttpRequest(method: string, url: string, statusCode?: number): void {
    this.addBreadcrumb({
      message: `${method} ${url}${statusCode ? ` → ${statusCode}` : ''}`,
      category: 'http',
      level: statusCode && statusCode >= 400 ? 'error' : 'info',
      data: {
        method,
        url,
        status_code: statusCode,
      },
    });
  }

  /**
   * 添加控制台日志面包屑
   * @param level 日志级别
   * @param message 日志消息
   * @param data 可选的数据对象
   */
  addConsoleLog(level: string, message: string, data?: any): void {
    this.addBreadcrumb({
      message,
      category: 'console',
      level: level as any,
      data: data ? { data } : undefined,
    });
  }

  /**
   * 添加查询面包屑
   * @param query 查询语句
   * @param duration 可选的执行时长（毫秒）
   */
  addQuery(query: string, duration?: number): void {
    this.addBreadcrumb({
      message: `Query: ${query.substring(0, 100)}${query.length > 100 ? '...' : ''}`,
      category: 'query',
      level: 'info',
      data: {
        query,
        duration,
      },
    });
  }

  /**
   * 添加导航面包屑
   * @param from 来源路径
   * @param to 目标路径
   */
  addNavigation(from: string, to: string): void {
    this.addBreadcrumb({
      message: `Navigation: ${from} → ${to}`,
      category: 'navigation',
      level: 'info',
      data: {
        from,
        to,
      },
    });
  }

  /**
   * 添加自定义面包屑
   * @param message 消息内容
   * @param data 可选的数据对象
   */
  addCustom(message: string, data?: Record<string, any>): void {
    this.addBreadcrumb({
      message,
      category: 'custom',
      level: 'info',
      data,
    });
  }

  /**
   * 记录导航（兼容性方法）
   * @param from 来源路径
   * @param to 目标路径
   */
  logNavigation(from: string, to: string): void {
    this.addNavigation(from, to);
  }

  /**
   * 记录用户操作
   * @param action 操作名称
   * @param data 可选的数据对象
   */
  logUserAction(action: string, data?: Record<string, any>): void {
    this.addBreadcrumb({
      message: `User action: ${action}`,
      category: 'user',
      level: 'info',
      data,
    });
  }

  /**
   * 记录 HTTP 请求（兼容性方法）
   * @param method HTTP 方法
   * @param url 请求 URL
   * @param statusCode 可选的 HTTP 状态码
   */
  logHttpRequest(method: string, url: string, statusCode?: number): void {
    this.addHttpRequest(method, url, statusCode);
  }

  /**
   * 清空面包屑（兼容性方法）
   */
  clearBreadcrumbs(): void {
    this.clear();
  }

  /**
   * 获取最大面包屑数量
   * @returns 最大面包屑数量
   */
  getMaxBreadcrumbs(): number {
    return this.maxBreadcrumbs;
  }
}
